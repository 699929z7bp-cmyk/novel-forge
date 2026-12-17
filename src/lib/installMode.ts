/**
 * 安装态：分清「用户自己双击安装包」和「软件里点更新」，这两种装完之后该落到哪里不一样。
 *
 * - fresh  —— 用户自己跑的安装包：装完第一次打开必须是登录前的状态（清掉令牌与位置记忆）。
 * - update —— 应用内自更新：登录态与刚才待的那一页都留着，起来直接回原处。
 *
 * 标记由安装器写：%LOCALAPPDATA%\com.novelforge.app\install-mode.txt，一个词，读完即删，
 * 免得下次正常启动又被当成换了一次安装。
 * 读不到（网页版、老安装器装的、文件被清掉）就当没有这件事，按原来的逻辑走。
 */
import { clearPlace } from './lastPlace'

export type InstallMode = 'fresh' | 'update'

const TOKEN_KEY = 'nf:sync-token'

let bootMode: InstallMode | null = null

/** 本次启动的安装态：App 靠它决定要不要把用户送回更新前那一页 */
export function getBootMode(): InstallMode | null {
  return bootMode
}

export function isDesktopApp(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

/** 取一次安装器留下的标记（Rust 侧读完就删，同一份标记只生效一次） */
export async function takeInstallMode(): Promise<InstallMode | null> {
  if (!isDesktopApp()) return null
  try {
    const { invoke } = await import('@tauri-apps/api/core')
    const m = await invoke<string | null>('take_install_mode')
    return m === 'fresh' || m === 'update' ? m : null
  } catch {
    // 老安装器没写标记，或者这条命令没注册：当成普通启动
    return null
  }
}

/**
 * 落地安装态。
 * fresh 只动登录态与本机位置记忆：书一个字不删 —— 云端那份是正本，登录后自己会回来；
 * 万一登录不上，本机这些书还在，不至于「装一次就空」。
 * 用户名（nf:sync-user）故意留着：登录页把上次的账号填好，少打一次字。
 */
export function applyInstallMode(mode: InstallMode | null): void {
  bootMode = mode
  if (mode !== 'fresh') return
  try {
    localStorage.removeItem(TOKEN_KEY)
  } catch {
    /* 隐私模式读不到存储，本来也留不住登录态 */
  }
  try {
    sessionStorage.removeItem(TOKEN_KEY)
  } catch {
    /* 同上 */
  }
  clearPlace()
}