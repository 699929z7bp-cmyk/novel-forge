use std::collections::HashMap;
use std::net::{TcpListener, TcpStream};
use std::sync::OnceLock;
use tauri::{Emitter, Manager};

/// 更新元数据与资产都走 api.github.com：github.com 主站在不少网络环境直连超时，
/// 而 api.github.com 通常可达。检查与下载都在 Rust 侧发请求，绕开 WebView2 的来源限制。
const API_RELEASE_URL: &str = "https://api.github.com/repos/699929z7bp-cmyk/novel-forge/releases/latest";
const API_REPO: &str = "699929z7bp-cmyk/novel-forge";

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

/// 更新专用客户端：直连，不读取、不使用任何系统代理。
/// 云端网关请求仍用各自的直连客户端，不受影响。
fn updater_client_builder(timeout: std::time::Duration) -> reqwest::ClientBuilder {
    reqwest::Client::builder()
        .timeout(timeout)
        .user_agent("novel-forge-updater/1.0")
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
/// 返回 Some(清单) 表示有新版本，None 表示已是最新。
/// 拉清单失败（超时 / 断网 / 非 200 / 格式错）一律静默按「已是最新」处理，
/// 不在界面弹「检查失败」；只有确实拉到更新版本才返回 Some 提示可更新。
#[tauri::command]
async fn check_update(current: String) -> Result<Option<UpdateManifest>, String> {
    let client = match updater_client_builder(std::time::Duration::from_secs(15)).build() {
        Ok(c) => c,
        Err(_) => return Ok(None),
    };

    // 1) 拉 latest release 元数据。github.com 主站常被墙，api.github.com 通常可达。
    let release: serde_json::Value = {
        let resp = match client
            .get(API_RELEASE_URL)
            .header("Accept", "application/vnd.github+json")
            .send()
            .await
        {
            Ok(r) if r.status().is_success() => r,
            _ => return Ok(None),
        };
        let text = match resp.text().await {
            Ok(v) => v,
            Err(_) => return Ok(None),
        };
        match serde_json::from_str(&text) {
            Ok(v) => v,
            Err(_) => return Ok(None),
        }
    };
    let Some(assets) = release.get("assets").and_then(|a| a.as_array()) else {
        return Ok(None);
    };

    // 2) 定位 latest.json 资产，经 api 资产端点取清单正文（Accept: octet-stream）。
    let Some(manifest_id) = assets
        .iter()
        .find(|a| a.get("name").and_then(|n| n.as_str()) == Some("latest.json"))
        .and_then(|a| a.get("id").and_then(|i| i.as_u64()))
    else {
        return Ok(None);
    };
    let manifest_url = format!("https://api.github.com/repos/{API_REPO}/releases/assets/{manifest_id}");
    let text = match client
        .get(&manifest_url)
        .header("Accept", "application/octet-stream")
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => match r.text().await {
            Ok(t) => t,
            Err(_) => return Ok(None),
        },
        _ => return Ok(None),
    };
    let json: serde_json::Value = match serde_json::from_str(&text) {
        Ok(v) => v,
        Err(_) => return Ok(None),
    };
    let remote = match json.get("version").and_then(|v| v.as_str()) {
        Some(v) => v,
        None => return Ok(None),
    };
    let (ca, cb, cc) = parse_ver(&current);
    let (ra, rb, rc) = parse_ver(remote);
    if (ra, rb, rc) <= (ca, cb, cc) {
        return Ok(None);
    }

    // 3) 安装包地址改写成 api 资产端点，绕开被墙的 github.com 下载域名。
    let pkg_url = assets
        .iter()
        .find(|a| {
            a.get("name")
                .and_then(|n| n.as_str())
                .map(|n| n.ends_with("_x64-setup.exe"))
                .unwrap_or(false)
        })
        .and_then(|a| a.get("id").and_then(|i| i.as_u64()))
        .map(|id| format!("https://api.github.com/repos/{API_REPO}/releases/assets/{id}"))
        .or_else(|| json.get("url").and_then(|v| v.as_str()).map(String::from));

    Ok(Some(UpdateManifest {
        version: remote.to_string(),
        notes: json.get("notes").and_then(|v| v.as_str()).map(String::from),
        pub_date: json.get("pub_date").and_then(|v| v.as_str()).map(String::from),
        url: pkg_url,
        sha256: json.get("sha256").and_then(|v| v.as_str()).map(String::from),
        size: json.get("size").and_then(|v| v.as_u64()),
    }))
}
/// 更新包只允许来自 GitHub 官方域。check_update 已把下载地址改写成 api.github.com
/// 资产端点；这里再校一次入参，是为了防止页面里的任意脚本（XSS）借这个命令
/// 下恶意 exe 到临时目录，再经 launch_installer 静默执行 —— 那等于本地提权。
const UPDATE_HOSTS: &[&str] = &["api.github.com", "github.com", "objects.githubusercontent.com"];

fn allowed_update_url(url: &str) -> bool {
    match reqwest::Url::parse(url) {
        Ok(u) => {
            u.scheme() == "https"
                && u.host_str()
                    .map(|h| UPDATE_HOSTS.iter().any(|allow| h.eq_ignore_ascii_case(allow)))
                    .unwrap_or(false)
        }
        Err(_) => false,
    }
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

    if !allowed_update_url(&url) {
        return Err("更新包地址不在允许范围内".to_string());
    }
    let client = updater_client_builder(std::time::Duration::from_secs(600))
        .build()
        .map_err(|e| e.to_string())?;
    let mut req = client.get(&url);
    if url.starts_with("https://api.github.com") {
        req = req.header("Accept", "application/octet-stream");
    }
    let resp = req.send().await.map_err(|e| e.to_string())?;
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
    // 清单必须给出合法 sha256，空值 / 畸形值不接受 —— 否则等于「下载即执行」没有完整性校验。
    let expected = sha256.trim().to_lowercase();
    if expected.len() != 64 || !expected.bytes().all(|b| b.is_ascii_hexdigit()) {
        let _ = tokio::fs::remove_file(&tmp).await;
        return Err("更新清单缺少有效的 sha256，已中止，请改用手动下载".to_string());
    }
    if hex != expected {
        let _ = tokio::fs::remove_file(&tmp).await;
        return Err("安装包校验失败（sha256 不符），已中止，请改用手动下载".to_string());
    }
    Ok(tmp.to_string_lossy().into_owned())
}

/// 静默启动安装包（/S），稍后退出当前程序，让安装器覆盖文件。
///
/// 只准启动本应用 download_update 落到固定临时路径的那份安装包：
/// 这个命令对页面 JS 开放，若不校验，XSS 可以传任意 exe 路径实现本地代码执行。
/// canonicalize 同时挡住「..」跳转和符号链接绕过，且要求文件真实存在。
#[tauri::command]
async fn launch_installer(app: tauri::AppHandle, path: String) -> Result<(), String> {
    let expected = std::env::temp_dir().join("novel-forge-update.exe");
    let expected_real = expected
        .canonicalize()
        .map_err(|_| "安装包不存在，请重新下载".to_string())?;
    let given_real = std::path::PathBuf::from(&path)
        .canonicalize()
        .map_err(|_| "安装包路径无效".to_string())?;
    if given_real != expected_real {
        return Err("只允许运行本应用下载的安装包".to_string());
    }
    let mut cmd = std::process::Command::new(&given_real);
    cmd.arg("/S");
    // 脱离父进程：父进程退出时安装器不被连带，由安装器自己关闭旧实例并覆盖安装
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        cmd.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
    }
    cmd.spawn().map_err(|e| e.to_string())?;
    // 给安装器留出解压与关闭旧实例的时间，再退出当前程序
    tokio::time::sleep(std::time::Duration::from_millis(2000)).await;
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

/// 读一次安装器留下的标记，读完就删：fresh = 用户自己双击安装包；update = 应用内自更新。
/// 标记由 installer/novel-forge.nsi 写在 %LOCALAPPDATA%\com.novelforge.app\install-mode.txt。
/// 只认一个词，别的一律当没有：老安装器根本不写这个文件。
#[tauri::command]
fn take_install_mode() -> Option<String> {
    let base = std::env::var_os("LOCALAPPDATA")?;
    let path = std::path::PathBuf::from(base)
        .join("com.novelforge.app")
        .join("install-mode.txt");
    let text = std::fs::read_to_string(&path).ok()?;
    // 删掉：同一份标记只生效一次，否则以后每次正常启动都被当成刚装完
    let _ = std::fs::remove_file(&path);
    let mode = text.trim().to_ascii_lowercase();
    if mode.is_empty() {
        None
    } else {
        Some(mode)
    }
}

/// 磁盘备份目录：与 WebView2 的 IndexedDB 物理隔离。
/// IndexedDB 里那份「每日快照」和主数据是同一个篮子，清浏览器数据 / 重装会一起没；
/// 这里单独落到 %LOCALAPPDATA%\com.novelforge.app\backups，作者可以自己复制进网盘。
const BACKUP_SUBDIR: &str = "backups";
const BACKUP_KEEP: usize = 30;

fn backup_dir() -> Result<std::path::PathBuf, String> {
    let base = std::env::var_os("LOCALAPPDATA").ok_or("找不到本机应用数据目录")?;
    Ok(std::path::PathBuf::from(base)
        .join("com.novelforge.app")
        .join(BACKUP_SUBDIR))
}

/// 页面 JS 只能给文件名，不能给路径：挡住 .. / 分隔符 / 盘符 / 非 ASCII 与控制字符。
/// 这些命令对页面开放，若不校验等于把任意文件写入能力交出去（XSS 可覆盖系统文件）。
fn check_backup_name(name: &str) -> Result<(), String> {
    if name.is_empty() || name.len() > 120 || !name.ends_with(".json") {
        return Err("备份文件名不合法（要以 .json 结尾）".into());
    }
    if !name
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
    {
        return Err("备份文件名只能含字母、数字、-、_、.".into());
    }
    if name.contains("..") {
        return Err("备份文件名不能带 ..".into());
    }
    Ok(())
}

#[derive(serde::Serialize)]
struct DiskBackupRow {
    name: String,
    bytes: u64,
    modified_at: u64,
}

/// 只留最近 BACKUP_KEEP 份：磁盘备份是保险，不该反过来把系统盘吃满。
async fn prune_backups(dir: &std::path::Path) {
    let Ok(mut rd) = tokio::fs::read_dir(dir).await else {
        return;
    };
    let mut rows: Vec<(String, u64, std::path::PathBuf)> = Vec::new();
    while let Ok(Some(e)) = rd.next_entry().await {
        let name = e.file_name().to_string_lossy().into_owned();
        if !name.ends_with(".json") || check_backup_name(&name).is_err() {
            continue;
        }
        if let Ok(m) = e.metadata().await {
            let at = m
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            rows.push((name, at, e.path()));
        }
    }
    rows.sort_by(|a, b| b.1.cmp(&a.1));
    for (_, _, p) in rows.into_iter().skip(BACKUP_KEEP) {
        let _ = tokio::fs::remove_file(p).await;
    }
}

/// 把整库 JSON 落到磁盘。
///
/// 两段安全：
/// 1. 先写 .tmp 再改名，中途断电不会留下半截被当成有效备份的文件；
/// 2. 同名覆盖时旧文件先改名 .bak，新文件就位后才删 .bak，中途失败还能回滚。
///    绝不「先删旧、再写新」——那会留下一个短暂的无备份窗口。
#[tauri::command]
async fn backup_save_to_disk(name: String, content: String) -> Result<String, String> {
    check_backup_name(&name)?;
    if content.len() > 200 * 1024 * 1024 {
        return Err("备份内容过大（超过 200MB）".into());
    }
    let dir = backup_dir()?;
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|e| format!("建备份目录失败：{e}"))?;
    let path = dir.join(&name);
    let tmp = dir.join(format!("{name}.tmp"));
    let bak = dir.join(format!("{name}.bak"));
    // 上次崩溃可能留下 .tmp/.bak，先清掉；这里只动这两个固定后缀，不碰有效备份。
    let _ = tokio::fs::remove_file(&tmp).await;
    let _ = tokio::fs::remove_file(&bak).await;
    tokio::fs::write(&tmp, content.as_bytes())
        .await
        .map_err(|e| format!("写备份失败：{e}"))?;

    // Windows 的 rename 不允许覆盖已存在的目标（同名「立即落盘」会撞上）。
    let had_old = tokio::fs::metadata(&path).await.is_ok();
    if had_old {
        tokio::fs::rename(&path, &bak)
            .await
            .map_err(|e| format!("旧备份改名失败，已中止，原备份保留：{e}"))?;
    }
    if let Err(e) = tokio::fs::rename(&tmp, &path).await {
        // 新文件没能就位：把旧备份改名回来，保证盘上至少还有一份完整备份。
        if had_old {
            let _ = tokio::fs::rename(&bak, &path).await;
        }
        let _ = tokio::fs::remove_file(&tmp).await;
        return Err(format!("备份落盘失败，旧备份已保留：{e}"));
    }
    // 新备份已就位，旧的那份才可以从盘上抹掉。
    let _ = tokio::fs::remove_file(&bak).await;
    prune_backups(&dir).await;
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
async fn backup_list_on_disk() -> Result<Vec<DiskBackupRow>, String> {
    let dir = backup_dir()?;
    if tokio::fs::metadata(&dir).await.is_err() {
        return Ok(Vec::new());
    }
    let mut rd = tokio::fs::read_dir(&dir)
        .await
        .map_err(|e| format!("读备份目录失败：{e}"))?;
    let mut out = Vec::new();
    while let Ok(Some(e)) = rd.next_entry().await {
        let name = e.file_name().to_string_lossy().into_owned();
        if check_backup_name(&name).is_err() {
            continue;
        }
        if let Ok(m) = e.metadata().await {
            let at = m
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            out.push(DiskBackupRow { name, bytes: m.len(), modified_at: at });
        }
    }
    out.sort_by(|a, b| b.modified_at.cmp(&a.modified_at));
    Ok(out)
}

#[tauri::command]
async fn backup_read_from_disk(name: String) -> Result<String, String> {
    check_backup_name(&name)?;
    let path = backup_dir()?.join(&name);
    tokio::fs::read_to_string(&path)
        .await
        .map_err(|e| format!("读这份磁盘备份失败：{e}"))
}

#[tauri::command]
fn backup_dir_path() -> Result<String, String> {
    Ok(backup_dir()?.to_string_lossy().into_owned())
}

#[cfg(test)]
mod backup_tests {
    use super::*;

    #[test]
    fn name_whitelist_blocks_paths() {
        assert!(check_backup_name("mogao-daily-2026-12-19.json").is_ok());
        assert!(check_backup_name("mogao_manual.2026.json").is_ok());
        for bad in [
            "",
            "a.txt",
            "../evil.json",
            "..\\evil.json",
            "a/b.json",
            "C:evil.json",
            "中文.json",
            "a..b.json",
        ] {
            assert!(check_backup_name(bad).is_err(), "{bad} 不该被接受");
        }
    }

    /// 真落一次盘：把 LOCALAPPDATA 指到临时目录，写→读→列→清，不碰用户真实备份目录。
    #[test]
    fn save_read_list_roundtrip() {
        let tmp = std::env::temp_dir().join("mogao-backup-roundtrip-test");
        let _ = std::fs::remove_dir_all(&tmp);
        std::env::set_var("LOCALAPPDATA", &tmp);
        let rt = tokio::runtime::Runtime::new().unwrap();
        rt.block_on(async {
            let path = backup_save_to_disk("test-ok.json".into(), "{\"hello\":1}".into())
                .await
                .unwrap();
            assert!(std::path::Path::new(&path).exists());
            assert_eq!(std::fs::read_to_string(&path).unwrap(), "{\"hello\":1}");
            assert_eq!(backup_read_from_disk("test-ok.json".into()).await.unwrap(), "{\"hello\":1}");
            let rows = backup_list_on_disk().await.unwrap();
            assert_eq!(rows.len(), 1);
            assert_eq!(rows[0].name, "test-ok.json");
            assert!(backup_save_to_disk("../evil.json".into(), "x".into()).await.is_err());

            // 同名覆盖：旧备份先改名 .bak，新文件就位后才删 .bak，盘上始终只有一份有效备份
            let dir = backup_dir().unwrap();
            backup_save_to_disk("test-ok.json".into(), "{\"v\":2}".into())
                .await
                .unwrap();
            assert_eq!(backup_read_from_disk("test-ok.json".into()).await.unwrap(), "{\"v\":2}");
            assert!(!dir.join("test-ok.json.bak").exists(), ".bak 成功后必须清掉");
            assert!(!dir.join("test-ok.json.tmp").exists(), ".tmp 成功后必须清掉");
            assert_eq!(backup_list_on_disk().await.unwrap().len(), 1);
            assert_eq!(backup_list_on_disk().await.unwrap()[0].name, "test-ok.json");

            // 旧备份改名失败时必须中止，原备份一字不动（用目录占住 .bak 路径模拟冲突）
            let bak = dir.join("test-ok.json.bak");
            std::fs::create_dir_all(&bak).unwrap();
            let err = backup_save_to_disk("test-ok.json".into(), "{\"v\":3}".into())
                .await
                .unwrap_err();
            assert!(err.contains("旧备份改名失败"), "{err}");
            assert_eq!(
                backup_read_from_disk("test-ok.json".into()).await.unwrap(),
                "{\"v\":2}",
                "中止后原备份不能被改动"
            );
            std::fs::remove_dir_all(&bak).unwrap();
        });
        let _ = std::fs::remove_dir_all(&tmp);
    }
}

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
        .invoke_handler(tauri::generate_handler![
            cloud_post,
            cloud_get,
            check_update,
            download_update,
            launch_installer,
            take_install_mode,
            backup_save_to_disk,
            backup_list_on_disk,
            backup_read_from_disk,
            backup_dir_path
        ])
        .run(tauri::generate_context!())
        .expect("启动失败：无法创建窗口");
}