import { db } from '../db/db'
import type { ChapterRow, ID, SnapshotRow } from '../db/types'
import { countWords } from './rules'

/** 每章留多少版；再多就按时间淘汰最老的 */
export const SNAPSHOT_KEEP = 20
/** 同一章两次自动快照至少隔两分钟，避免一口气存出十几条 */
const MIN_GAP = 120000

/**
 * 存一版正文。
 * 只在「会丢字」的时刻调用：手动保存前、删掉一大段前、恢复历史前、AI 改写前。
 * 空白内容不留，省得列表里全是空行。
 */
export async function snapshotChapter(
  chapter: Pick<ChapterRow, 'id' | 'projectId' | 'index'>,
  content: string,
  reason: string,
): Promise<boolean> {
  if (!chapter.id || !content.trim()) return false
  // 和最新一版内容相同就没有信息量，存了只会把有用的历史挤出去（连按 Ctrl+S 会走到这里）。
  // 只比正文快照：细纲页往同一张表写 kind='plan' 的摘要版，那种 content 不是正文，
  // 拿它当基准会让正文快照出现重复条目（P0：历史列表混进细纲摘要）。
  const top = (await listSnapshots(chapter.id))[0]
  if (top && top.content === content) return false
  // 手动保存和恢复前都是「人主动要留一版」，不能被人性化的去抖吃掉；
  // 自动触发的那种（一次删掉一大段）才需要压频次。
  if (
    reason !== '恢复前' &&
    reason !== '手动保存前' &&
    reason !== 'AI 改写前' &&
    reason !== '冲突覆盖前留底'
  ) {
    const last = await latestAt(chapter.id)
    if (last && Date.now() - last < MIN_GAP) return false
  }
  const row: SnapshotRow = {
    projectId: chapter.projectId,
    chapterId: chapter.id,
    index: chapter.index,
    words: countWords(content),
    content,
    at: Date.now(),
    reason,
  }
  await db.snapshots.add(row)
  await pruneSnapshots(chapter.id)
  return true
}

async function latestAt(chapterId: ID): Promise<number | null> {
  const rows = await db.snapshots.where('chapterId').equals(chapterId).toArray()
  // 只算正文快照：细纲历史（kind='plan'）不该压制正文的自动留版频次
  const body = rows.filter((r) => r.kind !== 'plan')
  if (!body.length) return null
  return body.reduce((m, r) => Math.max(m, r.at), 0)
}

/**
 * 新的排前面：列表第一眼要看的是「刚才那一版」。
 * 只返回正文快照。细纲字段快照（kind='plan'，内容是一行目标/冲突摘要）存在同一张表里，
 * 绝不能出现在正文历史——否则点「恢复这一版」会把整章正文换成一行摘要。
 */
export async function listSnapshots(chapterId: ID): Promise<SnapshotRow[]> {
  const rows = await db.snapshots.where('chapterId').equals(chapterId).toArray()
  return rows.filter((r) => r.kind !== 'plan').sort((a, b) => b.at - a.at)
}

async function pruneSnapshots(chapterId: ID): Promise<void> {
  const rows = await listSnapshots(chapterId)
  const extra = rows.slice(SNAPSHOT_KEEP)
  if (extra.length) await db.snapshots.bulkDelete(extra.map((r) => r.id!))
}

/** 删章时一起清掉，别让快照在库里孤着 */
export async function dropSnapshots(chapterId: ID): Promise<void> {
  await db.snapshots.where('chapterId').equals(chapterId).delete()
}
