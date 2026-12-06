import { db } from '../db/db'
import type { ChapterRow, ID, TrashRow } from '../db/types'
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

export function daysLeft(row: TrashRow, days = TRASH_DAYS): number {
  const gone = Math.floor((Date.now() - row.deletedAt) / 86400000)
  return Math.max(0, days - gone)
}
