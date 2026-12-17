import { db } from '../db/db'
import { buildBackup, applyBackup, type BackupPayload } from './backup'
import type { LocalBackupRow } from '../db/types'

/** 本机快照只留最近 7 份，超出删最旧 */
const KEEP = 7

/**
 * 本地时区的日期键：用 toISOString 会把北京时间 0–8 点算成前一天。
 * 抽成纯函数是为了能测「凌晨 0:30 仍算当天」——这条靠人点一遍永远测不准。
 */
export function dayKeyOf(d: Date = new Date()): string {
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

function todayKey(): string {
  return dayKeyOf()
}

/**
 * 每天第一次进应用时落一份本机快照；当天已有就跳过，失败不挡使用。
 * 查询与写入放在同一个事务里再查一次：并发/重复调用（含 StrictMode 双执行）不会写出两份。
 */
export async function ensureDailyBackup(): Promise<void> {
  const day = todayKey()
  if (await db.localBackups.where('day').equals(day).count()) return
  const payload = await buildBackup()
  const bytes = new Blob([JSON.stringify(payload)]).size
  await db.transaction('rw', db.localBackups, async () => {
    const dup = await db.localBackups.where('day').equals(day).first()
    if (dup) return
    await db.localBackups.add({ day, createdAt: Date.now(), payload, bytes } as Omit<LocalBackupRow, 'id'>)
    const all = await db.localBackups.orderBy('createdAt').reverse().toArray()
    for (const old of all.slice(KEEP)) await db.localBackups.delete(old.id!)
  })
}

export async function listLocalBackups(): Promise<LocalBackupRow[]> {
  return db.localBackups.orderBy('createdAt').reverse().toArray()
}

/** 从一份本机快照整库恢复；调用方自己负责「当前库已另有备份」的前提 */
export async function restoreLocalBackup(id: number): Promise<void> {
  const row = await db.localBackups.get(id)
  if (!row) throw new Error('这份快照已经不在了')
  await applyBackup(row.payload as BackupPayload)
}

export async function deleteLocalBackup(id: number): Promise<void> {
  await db.localBackups.delete(id)
}