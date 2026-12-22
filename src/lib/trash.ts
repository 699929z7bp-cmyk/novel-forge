import { db } from '../db/db'
import { newGid } from '../db/gid'
import type { ChapterRow, ID, SettingTableName, SettingTrashRow, TrashRow } from '../db/types'
import { dropSnapshots } from './snapshots'

/** 回收站保留天数：超过就彻底清掉，和墨稿一致 */
export const TRASH_DAYS = 7

/**
 * 删章 = 搬进回收站。
 * 不重排后面章节的章号：追读表、时间线校验都是以章号为锚的，
 * 重排会把「第 6 章掉量」这类历史判断全部错位。
 */
export async function trashChapter(chapterId: ID): Promise<void> {
  const row = await db.chapters.get(chapterId)
  if (!row) return
  const { id: _drop, ...snapshot } = row
  const entry: TrashRow = {
    projectId: row.projectId,
    index: row.index,
    chapter: snapshot,
    deletedAt: Date.now(),
  }
  await db.transaction('rw', db.chapters, db.trash, async () => {
    await db.trash.add(entry)
    await db.chapters.delete(chapterId)
  })
  // 章都没了，留着快照只会在库里发霉
  await dropSnapshots(chapterId)
}

export function listTrash(projectId: ID): Promise<TrashRow[]> {
  return db.trash.where('projectId').equals(projectId).toArray()
}

/**
 * 恢复：原章号还空着就回原位，否则排到队尾。
 * 返回实际落在第几章，供 UI 提示。
 */
export async function restoreChapter(trashId: ID): Promise<number | null> {
  const entry = await db.trash.get(trashId)
  if (!entry) return null
  const siblings = await db.chapters.where('projectId').equals(entry.projectId).toArray()
  const used = new Set(siblings.map((c) => c.index))
  const maxIndex = siblings.reduce((m, c) => Math.max(m, c.index), 0)
  const index = used.has(entry.index) ? maxIndex + 1 : entry.index
  const restored: ChapterRow = { ...entry.chapter, index, updatedAt: Date.now() }
  await db.transaction('rw', db.chapters, db.trash, async () => {
    await db.chapters.add(restored)
    await db.trash.delete(trashId)
  })
  return index
}

export async function purgeTrash(trashId: ID): Promise<void> {
  await db.trash.delete(trashId)
}

/** 启动时清一次过期项；返回清掉的条数 */
export async function purgeExpiredTrash(days = TRASH_DAYS): Promise<number> {
  const cutoff = Date.now() - days * 86400000
  try {
    return await db.trash.where('deletedAt').below(cutoff).delete()
  } catch {
    return 0
  }
}

/** 还剩几天：章节回收站与设定回收站共用同一个承诺 */
export function daysLeftAt(deletedAt: number, days = TRASH_DAYS): number {
  const gone = Math.floor((Date.now() - deletedAt) / 86400000)
  return Math.max(0, days - gone)
}

export function daysLeft(row: TrashRow, days = TRASH_DAYS): number {
  return daysLeftAt(row.deletedAt, days)
}

/* ---------------- 设定回收站（B1-2） ---------------- */

/** 表名 → 界面上怎么称呼，回收站里拼「临江新村 · 地名」用 */
const TABLE_LABEL: Record<SettingTableName, string> = {
  worldDims: '世界观',
  factions: '势力',
  goldenFingers: '金手指',
  terms: '名词',
  constraints: '约束',
  numericFacts: '数值',
  timeline: '年表',
  materials: '素材',
  foreshadows: '伏笔',
  relations: '关系',
}

export const settingTableLabel = (table: SettingTableName): string => TABLE_LABEL[table]

type AnyRow = Record<string, unknown> & { id?: ID; projectId: ID }

const nameOf = (row: AnyRow): string => {
  // 伏笔没有 name/title，正文就是它的名字；取第一句，别把回收站撑成长条
  const pick = ['name', 'label', 'dimension', 'title', 'content'] as const
  for (const k of pick) {
    const v = row[k]
    if (typeof v === 'string' && v.trim()) {
      const flat = v.trim().replace(/\s+/g, ' ')
      return k === 'content' && flat.length > 40 ? `${flat.slice(0, 40)}…` : flat
    }
  }
  return '未命名'
}

/**
 * 删一条设定 = 整行进回收站。
 *
 * 快照取自库里的那一行，不用界面草稿：草稿可能有没落库的最后 350ms 输入，
 * 恢复一条「半截」比恢复不到更让人困惑。
 */
export async function trashSetting(
  table: SettingTableName,
  row: Pick<AnyRow, 'id' | 'projectId'>,
  /** 回收站里怎么显示这一条。关系没有 name/title，只能由调用方拼「甲 → 乙 · 类型」 */
  labelOverride?: string,
): Promise<ID | null> {
  if (row.id == null) return null
  const t = db.table(table)
  const fresh = (await t.get(row.id)) as AnyRow | undefined
  if (!fresh) return null
  // gid 一起留下：恢复时云端能按同一个 gid 把这一行 upsert 回来，
  // 剥掉 gid 的话「删了又恢复」在别的设备上会变成两条（一条已删、一条新的）
  const { id, ...snapshot } = fresh
  const extra = typeof fresh.type === 'string' && fresh.type ? ` · ${fresh.type}` : ''
  const entry: SettingTrashRow = {
    projectId: fresh.projectId,
    table,
    rowId: id as ID,
    snapshot: snapshot as Record<string, unknown>,
    label: labelOverride ?? `${nameOf(fresh)}${extra} · ${TABLE_LABEL[table]}`,
    deletedAt: Date.now(),
  }
  const trashId = await db.transaction('rw', t, db.settingTrash, async () => {
    const key = await db.settingTrash.add(entry)
    await t.delete(id as ID)
    return key as ID
  })
  return trashId
}

/**
 * 恢复一条设定：原 id 还空着就沿用（引用、关系、图上的边都不断），
 * 被占用就作为新行插入，至少内容不丢。
 */
export async function restoreSetting(trashId: ID): Promise<SettingTableName | null> {
  const entry = await db.settingTrash.get(trashId)
  if (!entry) return null
  const t = db.table(entry.table)
  const taken = (await t.get(entry.rowId)) != null
  await db.transaction('rw', t, db.settingTrash, async () => {
    if (taken) {
      // 原 id 被占：只能插一条新的，但 gid 不能跟着复用，否则本机两条同 gid，推送会互相覆盖
      const fresh = typeof entry.snapshot.gid === 'string' ? { gid: newGid() } : {}
      await t.add({ ...entry.snapshot, ...fresh })
    } else await t.put({ ...entry.snapshot, id: entry.rowId })
    await db.settingTrash.delete(trashId)
  })
  return entry.table
}

export async function purgeSetting(trashId: ID): Promise<void> {
  await db.settingTrash.delete(trashId)
}

export function listSettingTrash(projectId: ID): Promise<SettingTrashRow[]> {
  return db.settingTrash
    .where('projectId')
    .equals(projectId)
    .toArray()
    .then((rows) => rows.sort((a, b) => b.deletedAt - a.deletedAt))
}

export async function settingTrashCount(projectId: ID): Promise<number> {
  try {
    return await db.settingTrash.where('projectId').equals(projectId).count()
  } catch {
    return 0
  }
}

/** 设定回收站也走 7 天，跟章节回收站同一个承诺 */
export async function purgeExpiredSettingTrash(days = TRASH_DAYS): Promise<number> {
  const cutoff = Date.now() - days * 86400000
  try {
    return await db.settingTrash.where('deletedAt').below(cutoff).delete()
  } catch {
    return 0
  }
}
