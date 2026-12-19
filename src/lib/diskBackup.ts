import { buildBackup, encryptPayload, readBackupFile, type ReadBackupResult } from './backup'
import { dayKeyOf } from './localBackup'
import { useApp } from '../store/app'

/**
 * 桌面版磁盘备份。
 *
 * 为什么要有这一层：主数据和「每日自动快照」都存在 WebView2 的 IndexedDB 里，
 * 是同一个篮子 —— 清浏览器数据、卸载重装、系统重装会一起没。这里把同一份整库 JSON
 * 另外落到用户目录的独立文件（Rust 侧固定路径，页面 JS 只能给文件名），
 * 与 IndexedDB 物理隔离，作者可以自己复制进网盘、换机时直接拿回来。
 *
 * 网页版没有这个能力：所有导出函数都安静地返回空/不做事，不报错、不打扰。
 */

export interface DiskBackupRow {
  name: string
  bytes: number
  modifiedAt: number
}

const DAY_KEY = 'nf:disk-backup-day'
const AT_KEY = 'nf:disk-backup-at'
const ERR_KEY = 'nf:disk-backup-error'

export const isDesktop = (): boolean =>
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

async function callDisk<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<T>(cmd, args)
}

const read = (k: string): string | null => {
  try {
    return localStorage.getItem(k)
  } catch {
    return null
  }
}
const write = (k: string, v: string): void => {
  try {
    localStorage.setItem(k, v)
  } catch {
    /* 隐私模式存不住不影响落盘本身 */
  }
}

/** 文件名必须和 Rust 的白名单一致（ASCII 字母数字 - _ . 且 .json 结尾） */
const stamp = (d = new Date()): string => {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

/** 备份落在哪：给界面显示，作者能自己找到并复制到别处 */
export async function diskBackupDir(): Promise<string | null> {
  if (!isDesktop()) return null
  try {
    return await callDisk<string>('backup_dir_path')
  } catch {
    return null
  }
}

export async function listDiskBackups(): Promise<DiskBackupRow[]> {
  if (!isDesktop()) return []
  try {
    const rows = await callDisk<DiskBackupRow[]>('backup_list_on_disk')
    return Array.isArray(rows) ? rows : []
  } catch {
    return []
  }
}

/** 上次成功落盘的时间；没有就返回 null */
export function lastDiskBackupAt(): number | null {
  const v = read(AT_KEY)
  const n = v ? Number(v) : 0
  return Number.isFinite(n) && n > 0 ? n : null
}

/** 距上次落盘几天；从没落过返回 null */
export function daysSinceDiskBackup(now = Date.now()): number | null {
  const at = lastDiskBackupAt()
  if (at == null) return null
  return Math.max(0, Math.floor((now - at) / 86_400_000))
}

export function lastDiskBackupError(): string | null {
  return read(ERR_KEY)
}

/**
 * 立刻落一份到磁盘。给了 password 就落加密包（和手动导出同一套 AES-GCM）。
 * 返回文件名；网页版返回 null。
 */
export async function saveDiskBackup(opts: { password?: string; prefix?: string } = {}): Promise<string | null> {
  if (!isDesktop()) return null
  const payload = await buildBackup()
  const body = opts.password
    ? JSON.stringify(await encryptPayload(payload, opts.password), null, 2)
    : JSON.stringify(payload, null, 2)
  const name = `${opts.prefix ?? 'mogao-manual'}-${stamp()}.json`
  await callDisk<string>('backup_save_to_disk', { name, content: body })
  write(AT_KEY, String(Date.now()))
  try {
    localStorage.removeItem(ERR_KEY)
  } catch {
    /* 同上 */
  }
  // 顶栏「距上次备份」读的是同一个值：落盘也算一次真备份
  useApp.getState().setLastExport(Date.now())
  return name
}

/** 读回一份磁盘备份，复用导入流程的文件校验与解密分支 */
export async function readDiskBackup(name: string): Promise<ReadBackupResult> {
  const text = await callDisk<string>('backup_read_from_disk', { name })
  const file = new File([text], name, { type: 'application/json' })
  return readBackupFile(file)
}

/**
 * 每天第一次进应用落一份磁盘备份。失败静默：这是后台保险，不能因为磁盘满
 * 或权限问题就弹窗打断写作；失败原因记下来给设置页显示。
 */
export async function ensureDailyDiskBackup(): Promise<void> {
  if (!isDesktop()) return
  const day = dayKeyOf()
  if (read(DAY_KEY) === day) return
  try {
    await saveDiskBackup({ prefix: 'mogao-daily' })
    write(DAY_KEY, day)
  } catch (e) {
    write(ERR_KEY, e instanceof Error ? e.message : '磁盘备份失败')
  }
}
