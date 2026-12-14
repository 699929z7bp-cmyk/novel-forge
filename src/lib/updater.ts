/**
 * 桌面端自更新（轻量自研，复用已有 reqwest，不依赖官方 updater 插件）。
 *
 * 链路：启动 / 定时拉 GitHub Release 的 latest.json → 版本比较 → 有新版顶栏提示；
 * 用户点「立即更新」→ Rust 流式下载安装包（update:progress 回报进度）→ sha256 校验
 * → 静默启动安装器并退出，由安装器覆盖文件。本机书稿数据不动。
 *
 * 边界：
 * - 只在桌面端检查；网页版刷新即得新前端，不走这里。
 * - 旧包（0.1.2）编译时无清单地址、不发起检查，无法被本机制唤醒提示，需手动升首次。
 * - 清单与安装包托管在 GitHub Releases：latest.json 由发版时生成并随包上传。
 */
import { isNewerVersion } from './version'
import { APP_VERSION } from './appInfo'

/** GitHub Release 最新资产：latest 会重定向到当前最新 tag 的文件 */
const MANIFEST_URL =
  'https://github.com/699929z7bp-cmyk/novel-forge/releases/latest/download/latest.json'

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
function inDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

/** 把清单文本解析成 UpdateInfo；缺 version 或格式不对当场抛错 */
function parseManifest(text: string): UpdateInfo {
  const json = JSON.parse(text) as {
    version?: string
    notes?: string
    pub_date?: string
    url?: string
    sha256?: string
    size?: number
  }
  if (!json.version) throw new Error('清单缺少 version 字段')
  return {
    version: json.version,
    notes: json.notes,
    pubDate: json.pub_date,
    url: json.url,
    sha256: json.sha256,
    size: json.size,
  }
}

/**
 * 拉取版本清单；非桌面端返回 null（当前环境不检查）。
 * 桌面端页面来源是 http://tauri.localhost，直连 GitHub 会被跨域判定拦住，
 * 交 Rust 的 cloud_get 转发（不带 Origin），与 cloud.ts / daosearch.ts 同一做法。
 */
async function fetchManifest(): Promise<UpdateInfo | null> {
  if (!inDesktop()) {
    const res = await fetch(MANIFEST_URL, { cache: 'no-store' })
    if (!res.ok) throw new Error(`清单请求失败：${res.status}`)
    return parseManifest(await res.text())
  }
  const { invoke } = await import('@tauri-apps/api/core')
  const [status, text] = await invoke<[number, string]>('cloud_get', {
    url: MANIFEST_URL,
    headers: { Accept: 'application/json', 'User-Agent': 'novel-forge-updater/1.0' },
  })
  if (status < 200 || status >= 300) throw new Error(`清单请求失败：${status}`)
  return parseManifest(text)
}

/** 检查是否有新版本；返回 null 表示当前环境不检查（网页版） */
export async function checkForUpdate(): Promise<UpdateInfo | null> {
  const manifest = await fetchManifest()
  if (!manifest) return null
  if (!isNewerVersion(APP_VERSION, manifest.version)) return null
  return manifest
}

/**
 * 应用更新：监听下载进度 → 调 Rust 下载并校验 → 静默启动安装器。
 * onProgress 回报 (已下载字节, 总字节)；总字节未知时为 0。
 */
export async function applyUpdate(
  onProgress?: (downloaded: number, total: number) => void,
): Promise<void> {
  if (!inDesktop()) throw new Error('网页版不支持应用内更新，刷新页面即可')
  const manifest = await fetchManifest()
  if (!manifest || !manifest.url) throw new Error('清单缺少安装包地址')

  const { listen } = await import('@tauri-apps/api/event')
  const unlisten = await listen<{ downloaded: number; total: number }>(
    'update:progress',
    (e) => onProgress?.(e.payload.downloaded, e.payload.total),
  )
  try {
    const { invoke } = await import('@tauri-apps/api/core')
    const path = await invoke<string>('download_update', {
      url: manifest.url,
      sha256: manifest.sha256 ?? '',
    })
    await invoke('launch_installer', { path })
  } finally {
    unlisten()
  }
}
