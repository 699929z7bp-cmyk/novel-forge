/**
 * 客户端版本号。发版时与 package.json、src-tauri/tauri.conf.json、
 * src-tauri/Cargo.toml 三处保持一致；自更新清单（latest.json）的 version
 * 高于这里才会提示可更新。
 */
export const APP_VERSION = '0.1.35'