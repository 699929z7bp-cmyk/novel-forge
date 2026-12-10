/**
 * 桌面端自更新抽象。
 *
 * 链路（Tauri 2 Updater）：启动 / 定时拉清单 latest.json → 版本比较 →
 * 有新版则后台下载增量或全量包 → 验签 → 提示后安装并重启。本机书稿数据保留。
 *
 * 本文件只做前端编排；Rust 侧真实下载 / 安装后续接 tauri-plugin-updater，
 * 步骤与待验证项见 docs/自更新-落地说明.md。清单地址留配置位，未配置时不发起请求。
 */
import { isNewerVersion } from './version'
import { APP_VERSION } from './appInfo'

/**
 * 版本清单地址：留空 = 不检查更新。
 * 上线后填现有云服务器静态目录下的 latest.json（与安装包 / delta 同目录）。
 */
const MANIFEST_URL = ''

export interface UpdateInfo {
  /** 清单里的新版本号 */
  version: string
  /** 更新说明（清单 notes） */
  notes?: string
  /** 发布时间（ISO，清单 pub_date） */
  pubDate?: string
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

/** 拉取版本清单；非桌面端或未配置地址时返回 null（当前环境不检查） */
async function fetchManifest(): Promise<UpdateInfo | null> {
  if (!inDesktop() || !MANIFEST_URL) return null
  const res = await fetch(MANIFEST_URL, { cache: 'no-store' })
  if (!res.ok) throw new Error(`清单请求失败：${res.status}`)
  const json = (await res.json()) as { version?: string; notes?: string; pub_date?: string }
  if (!json.version) throw new Error('清单缺少 version 字段')
  return { version: json.version, notes: json.notes, pubDate: json.pub_date }
}

/** 检查是否有新版本；返回 null 表示当前环境不检查（网页版 / 未配置清单地址） */
export async function checkForUpdate(): Promise<UpdateInfo | null> {
  const manifest = await fetchManifest()
  if (!manifest) return null
  if (!isNewerVersion(APP_VERSION, manifest.version)) return null
  return manifest
}

/**
 * 应用更新：桌面端调 Rust 命令，由插件完成下载、验签、安装并重启；
 * 网页版不支持应用内更新（刷新即可拿到新前端）。
 */
export async function applyUpdate(): Promise<void> {
  if (!inDesktop()) throw new Error('网页版不支持应用内更新，请刷新页面')
  const { invoke } = await import('@tauri-apps/api/core')
  // TODO(updater)：Rust 侧命令接 tauri-plugin-updater 的 downloadAndInstall，见落地说明
  await invoke('apply_update')
}