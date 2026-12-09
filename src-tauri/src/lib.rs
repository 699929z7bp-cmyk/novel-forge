use std::collections::HashMap;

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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![cloud_post])
        .run(tauri::generate_context!())
        .expect("启动失败：无法创建窗口");
}
