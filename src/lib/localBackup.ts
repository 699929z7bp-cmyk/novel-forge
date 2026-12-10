import { db } from '../db/db'
import { buildBackup, applyBackup, type BackupPayload } from './backup'
import type { LocalBackupRow } from '../db/types'

/** 本机快照只留最近 7 份，超出删最旧 */
const KEEP = 7

function todayKey(): string {
  return new Date().toISOString().slice(0, 10)
}

/** 每天第一次进应用时落一份本机快照；当天已有就跳过。失败不挡使用，下次进来再补。 */
export async function ensureDailyBackup(): Promise<void> {
  const day = todayKey()
  const hit = await db.localBackups.where('day').equals(day).first()
  if (hit) return
  const payload = await buildBackup()
  const bytes = new Blob([JSON.stringify(payload)]).size
  await db.localBackups.add({ day, createdAt: Date.now(), payload, bytes } as Omit<LocalBackupRow, 'id'>)
  const all = await db.localBackups.orderBy('createdAt').reverse().toArray()
  for (const old of all.slice(KEEP)) await db.localBackups.delete(old.id!)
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