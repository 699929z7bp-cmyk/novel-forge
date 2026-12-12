use std::collections::HashMap;
use std::net::{TcpListener, TcpStream};
use std::sync::OnceLock;
use tauri::Manager;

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
        .invoke_handler(tauri::generate_handler![cloud_post])
        .run(tauri::generate_context!())
        .expect("启动失败：无法创建窗口");
}