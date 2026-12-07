/**
 * API Key 的落点：只在本次会话（sessionStorage），不进 localStorage、不进备份。
 * 关掉浏览器/桌面窗口即失效——比明文长期留在本机更安全，代价是重开窗口要重填。
 * 万一 sessionStorage 不可用（隐私模式），只留内存副本。
 */
const KEY = 'nf:ai-key'
let memory = ''

export function readKey(): string {
  try {
    return sessionStorage.getItem(KEY) ?? memory
  } catch {
    return memory
  }
}

export function writeKey(v: string): void {
  memory = v
  try {
    if (v) sessionStorage.setItem(KEY, v)
    else sessionStorage.removeItem(KEY)
  } catch {
    /* 隐私模式：只留内存 */
  }
}
