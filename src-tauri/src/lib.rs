use std::collections::HashMap;
use std::net::{TcpListener, TcpStream};
use std::sync::OnceLock;
use tauri::{Emitter, Manager};

/// 更新清单托管在 GitHub Releases：latest 会重定向到当前最新 tag 的资产。
/// 检查与下载都在 Rust 侧发请求，绕开 WebView2 的 tauri.localhost 来源限制。
const MANIFEST_URL: &str = "https://github.com/699929z7bp-cmyk/novel-forge/releases/latest/download/latest.json";

/// 拉到的更新清单，序列化为前端 UpdateInfo（pubDate 对齐前端字段名）。
#[derive(serde::Serialize)]
struct UpdateManifest {
    version: String,
    notes: Option<String>,
    #[serde(rename = "pubDate")]
    pub_date: Option<String>,
    url: Option<String>,
    sha256: Option<String>,
    size: Option<u64>,
}

/// 解析主.次.补丁三段整数；忽略 v 前缀与非数字尾巴，缺段补 0。
fn parse_ver(v: &str) -> (u64, u64, u64) {
    let mut it = v.trim().trim_start_matches('v').split('.');
    let a = it.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
    let b = it.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
    let c = it.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
    (a, b, c)
}

/// 桌面版专用的 HTTP 出口。
///
/// 为什么不直接在页面里 fetch：Tauri 在 Windows 上的页面来源是 http://tauri.localhost，
/// 云开发网关按 Origin 校验来源，这个来源不在名单里 —— 预检直接 403 且不带 CORS 头，
/// 页面只能拿到「Failed to fetch」。插件的 fetch 也会把 Origin 一起带过去，照样 403。
/// 这里用 reqwest 自己发，请求里没有 Origin，网关按普通请求处理。
#[tauri::command]
async fn cloud_post(
    url: String,
    headers: HashMap<String, String>,
    body: String,
) -> Result<(u16, String), String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())?;
    let mut req = client.post(&url).body(body);
    for (k, v) in headers {
        req = req.header(k, v);
    }
    let res = req.send().await.map_err(|e| e.to_string())?;
    let status = res.status().as_u16();
    let text = res.text().await.map_err(|e| e.to_string())?;
    Ok((status, text))
}

/// 桌面版通用 GET 出口：给第三方数据源（如 DaoSearch）用。
///
/// 为什么不在页面里 fetch：第三方按 Origin 校验 / 禁跨域，WebView2 的
/// tauri.localhost 来源会被直接拒（cors_not_allowed）。这里用 reqwest 自己发，
/// 请求不带 Origin，按普通请求处理。与 cloud_post 同一套思路，只是方法为 GET。
#[tauri::command]
async fn cloud_get(
    url: String,
    headers: HashMap<String, String>,
) -> Result<(u16, String), String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())?;
    let mut req = client.get(&url);
    for (k, v) in headers {
        req = req.header(k, v);
    }
    let res = req.send().await.map_err(|e| e.to_string())?;
    let status = res.status().as_u16();
    let text = res.text().await.map_err(|e| e.to_string())?;
    Ok((status, text))
}

/// 检查更新：Rust 直接拉清单、解析、比对版本。
/// 返回 Some(清单) 表示有新版本，None 表示已是最新；网络 / 格式错误返回 Err，
/// 错误信息带具体原因，前端直接展示，不再笼统报「检查失败」。
#[tauri::command]
async fn check_update(current: String) -> Result<Option<UpdateManifest>, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .user_agent("novel-forge-updater/1.0")
        .build()
        .map_err(|e| format!("初始化网络失败：{e}"))?;
    let resp = client
        .get(MANIFEST_URL)
        .send()
        .await
        .map_err(|e| format!("连不上更新服务器：{e}"))?;
    if !resp.status().is_success() {
        return Err(format!("更新清单返回 HTTP {}", resp.status()));
    }
    let text = resp.text().await.map_err(|e| format!("读取清单失败：{e}"))?;
    let json: serde_json::Value =
        serde_json::from_str(&text).map_err(|_| "更新清单格式错误".to_string())?;
    let remote = json
        .get("version")
        .and_then(|v| v.as_str())
        .ok_or("清单缺少 version 字段")?;
    let (ca, cb, cc) = parse_ver(&current);
    let (ra, rb, rc) = parse_ver(remote);
    if (ra, rb, rc) <= (ca, cb, cc) {
        return Ok(None);
    }
    Ok(Some(UpdateManifest {
        version: remote.to_string(),
        notes: json.get("notes").and_then(|v| v.as_str()).map(String::from),
        pub_date: json.get("pub_date").and_then(|v| v.as_str()).map(String::from),
        url: json.get("url").and_then(|v| v.as_str()).map(String::from),
        sha256: json.get("sha256").and_then(|v| v.as_str()).map(String::from),
        size: json.get("size").and_then(|v| v.as_u64()),
    }))
}

/// 下载更新包到临时目录，边下边算 sha256，分块经 `update:progress` 回报进度。
/// 校验通过返回临时文件路径；校验失败 / 网络错返回 Err。
#[tauri::command]
async fn download_update(
    app: tauri::AppHandle,
    url: String,
    sha256: String,
) -> Result<String, String> {
    use futures_util::StreamExt;
    use sha2::Digest;
    use tokio::io::AsyncWriteExt;

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(600))
        .build()
        .map_err(|e| e.to_string())?;
    let resp = client.get(&url).send().await.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("下载失败：HTTP {}", resp.status()));
    }
    let total = resp.content_length().unwrap_or(0);
    let tmp = std::env::temp_dir().join("novel-forge-update.exe");
    let mut file = tokio::fs::File::create(&tmp)
        .await
        .map_err(|e| e.to_string())?;
    let mut stream = resp.bytes_stream();
    let mut downloaded: u64 = 0;
    let mut hasher = sha2::Sha256::new();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| e.to_string())?;
        hasher.update(&chunk);
        downloaded += chunk.len() as u64;
        file.write_all(&chunk).await.map_err(|e| e.to_string())?;
        let _ = app.emit(
            "update:progress",
            serde_json::json!({ "downloaded": downloaded, "total": total }),
        );
    }
    file.flush().await.map_err(|e| e.to_string())?;
    let digest = hasher.finalize();
    let hex: String = digest.iter().map(|b| format!("{:02x}", b)).collect();
    if !sha256.is_empty() && hex != sha256.trim().to_lowercase() {
        return Err("安装包校验失败（sha256 不符），已中止，请改用手动下载".to_string());
    }
    Ok(tmp.to_string_lossy().into_owned())
}

/// 静默启动安装包（/S），稍后退出当前程序，让安装器覆盖文件。
#[tauri::command]
async fn launch_installer(app: tauri::AppHandle, path: String) -> Result<(), String> {
    std::process::Command::new(&path)
        .arg("/S")
        .spawn()
        .map_err(|e| e.to_string())?;
    tokio::time::sleep(std::time::Duration::from_millis(1200)).await;
    app.exit(0);
    #[allow(unreachable_code)]
    Ok(())
}

/// 单实例闸门：用本机端口当进程间锁，必须在窗口出现之前就抢。
/// 抢不到说明已经有一份在跑 —— 那份占着 WebView2 数据目录，第二个进程即使起来也只能读到空库，
/// 表现就是白屏几秒然后闪退，看着跟崩溃一模一样。
const INSTANCE_ADDR: &str = "127.0.0.1:47613";
static LOCK: OnceLock<TcpListener> = OnceLock::new();

fn claim_instance() -> bool {
    match TcpListener::bind(INSTANCE_ADDR) {
        Ok(l) => {
            let _ = LOCK.set(l);
            true
        }
        Err(_) => false,
    }
}

/// 已经在跑的那一份收到「有人又点了一次启动」，把窗口顶到最前面提醒一下。
fn serve_wakeup(app: &tauri::AppHandle) {
    let Some(l) = LOCK.get() else {
        return;
    };
    let Ok(l) = l.try_clone() else {
        return;
    };
    let handle = app.clone();
    std::thread::spawn(move || {
        for conn in l.incoming() {
            if conn.is_err() {
                continue;
            }
            if let Some(w) = handle.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                // Windows 不让后台进程随便抢前台，set_focus 常被按回去；
                // 先短暂置顶，窗口会明显跳到最前面。
                let _ = w.set_always_on_top(true);
                std::thread::sleep(std::time::Duration::from_millis(450));
                let _ = w.set_always_on_top(false);
                let _ = w.set_focus();
            }
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // 这一步必须早于 tauri::Builder：晚一步，第二个实例会把窗口先画出来再退出，
    // 用户看到的就是「白屏闪一下没了」。
    if !claim_instance() {
        let _ = TcpStream::connect(INSTANCE_ADDR);
        std::thread::sleep(std::time::Duration::from_millis(120));
        std::process::exit(0);
    }
    tauri::Builder::default()
        .setup(|app| {
            serve_wakeup(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![cloud_post, cloud_get, check_update, download_update, launch_installer])
        .run(tauri::generate_context!())
        .expect("启动失败：无法创建窗口");
}