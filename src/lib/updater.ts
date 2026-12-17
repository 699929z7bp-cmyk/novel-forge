/**
 * 桌面端自更新（轻量自研，复用已有 reqwest，不依赖官方 updater 插件）。
 *
 * 链路：Rust 的 check_update 拉 GitHub Release 的 latest.json 并比对版本 → 有新版顶栏提示；
 * 用户点「立即更新」→ Rust 流式下载安装包（update:progress 回报进度）→ sha256 校验
 * → 静默启动安装器并退出，由安装器覆盖文件。本机书稿数据不动。
 *
 * 边界：
 * - 只在桌面端检查；网页版刷新即得新前端，不走这里。
 * - 旧包（0.1.2）编译时无清单地址、不发起检查，无法被本机制唤醒提示，需手动升首次。
 * - 清单与安装包托管在 GitHub Releases：latest.json 由发版时生成并随包上传。
 */
import { APP_VERSION } from './appInfo'

export interface UpdateInfo {
  /** 清单里的新版本号 */
  version: string
  /** 更新说明（清单 notes） */
  notes?: string
  /** 发布时间（ISO，清单 pub_date） */
  pubDate?: string
  /** 安装包直链（清单 url） */
  url?: string
  /** 安装包 sha256（小写十六进制，清单 sha256） */
  sha256?: string
  /** 安装包字节数（清单 size，仅用于展示） */
  size?: number
}

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'uptodate'
  | 'updating'
  | 'error'

/** 是否跑在桌面端（与 cloud.ts 的判断保持一致） */
export function isDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

/**
 * 检查是否有新版本；返回 null 表示已是最新，或当前环境不检查（网页版）。
 * 桌面端由 Rust 的 check_update 直接拉清单并比对版本，绕开 WebView2 的
 * tauri.localhost 来源限制；网络 / 格式错误以 Error 抛出，由调用方展示具体原因。
 */
export async function checkForUpdate(): Promise<UpdateInfo | null> {
  if (!isDesktop()) return null
  const { invoke } = await import('@tauri-apps/api/core')
  return await invoke<UpdateInfo | null>('check_update', { current: APP_VERSION })
}

/**
 * 应用更新：监听下载进度 → 调 Rust 下载并校验 → 静默启动安装器。
 * onProgress 回报 (已下载字节, 总字节)；总字节未知时为 0。
 */
export async function applyUpdate(
  onProgress?: (downloaded: number, total: number) => void,
): Promise<void> {
  if (!isDesktop()) throw new Error('网页版不支持应用内更新，刷新页面即可')
  const { invoke } = await import('@tauri-apps/api/core')
  const manifest = await invoke<UpdateInfo | null>('check_update', { current: APP_VERSION })
  if (!manifest || !manifest.url) throw new Error('清单缺少安装包地址')

  const { listen } = await import('@tauri-apps/api/event')
  const unlisten = await listen<{ downloaded: number; total: number }>(
    'update:progress',
    (e) => onProgress?.(e.payload.downloaded, e.payload.total),
  )
  try {
    const path = await invoke<string>('download_update', {
      url: manifest.url,
      sha256: manifest.sha256 ?? '',
    })
    await invoke('launch_installer', { path })
  } finally {
    unlisten()
  }
}
