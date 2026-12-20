import { db } from '../db/db'
import type { ChapterRow, ID, SnapshotRow } from '../db/types'
import { countWords } from './rules'

/** 手动留多少版；再多就按时间淘汰最老的 */
export const SNAPSHOT_KEEP = 20
/** 自动留多少版：自动存档是「顺手」，不该和手动存档抢位置 */
export const AUTO_SNAP_KEEP = 12
/** 同一章两次自动快照至少隔两分钟，避免一口气存出十几条 */
const MIN_GAP = 120000
const DAY = 24 * 3600 * 1000

/**
 * 快照分三桶，淘汰规则不一样（第 8 批 8-4）。
 *
 * 以前是「一刀 20 条」，结果是：连按 20 次 Ctrl+S 之后，三天前那次
 * 「批量替换前」的整章底稿被挤掉了 —— 偏偏那是唯一能整批回滚的东西。
 */
export type SnapBucket = 'manual' | 'auto' | 'danger'

/** 这些是「人会心疼」的时刻：不限量，只在超过一周后按周折叠成一条 */
const DANGER_REASONS = new Set(['AI 改写前', '批量替换前', '冲突覆盖前留底', '恢复前'])
/** 这些是机器自己留的：留够最近的就行 */
const AUTO_REASONS = new Set(['自动存档', '删掉一大段前'])

export function bucketOf(reason: string): SnapBucket {
  if (DANGER_REASONS.has(reason)) return 'danger'
  if (AUTO_REASONS.has(reason)) return 'auto'
  return 'manual'
}

/** 自然周（周一为界）的键，用来折叠一周内的多条危险快照 */
function weekKey(at: number): string {
  const d = new Date(at)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}

/**
 * 算出该删哪些（纯函数，便于单测）：
 * - 手动：最新 20 条；
 * - 自动：最新 12 条；
 * - 危险：7 天内全留，更老的每个自然周只留最新一条。
 */
export function planPrune(rows: ReadonlyArray<SnapshotRow>, now = Date.now()): number[] {
  const out: number[] = []
  const sorted = [...rows].sort((a, b) => b.at - a.at)
  const bucket: Record<SnapBucket, SnapshotRow[]> = { manual: [], auto: [], danger: [] }
  for (const r of sorted) bucket[bucketOf(r.reason)].push(r)

  out.push(...bucket.manual.slice(SNAPSHOT_KEEP).map((r) => r.id!))
  out.push(...bucket.auto.slice(AUTO_SNAP_KEEP).map((r) => r.id!))

  const weeks = new Set<string>()
  for (const r of bucket.danger) {
    if (now - r.at <= 7 * DAY) continue
    const k = weekKey(r.at)
    if (weeks.has(k)) out.push(r.id!)
    else weeks.add(k)
  }
  return out
}

export interface SnapGroup {
  label: string
  rows: SnapshotRow[]
}

/** 历史列表按「今天 / 昨天 / 更早」分组：一屏十版，不分组就得自己看日期 */
export function groupSnaps(rows: ReadonlyArray<SnapshotRow>, now = Date.now()): SnapGroup[] {
  const t0 = new Date(now)
  t0.setHours(0, 0, 0, 0)
  const today = t0.getTime()
  const g: SnapGroup[] = [
    { label: '今天', rows: [] },
    { label: '昨天', rows: [] },
    { label: '更早', rows: [] },
  ]
  for (const r of rows) {
    if (r.at >= today) g[0].rows.push(r)
    else if (r.at >= today - DAY) g[1].rows.push(r)
    else g[2].rows.push(r)
  }
  return g.filter((x) => x.rows.length > 0)
}

/**
 * 存一版正文。
 * 只在「会丢字」的时刻调用：手动保存前、自动存档、删掉一大段前、恢复历史前、AI 改写前、批量替换前。
 * 空白内容不留，省得列表里全是空行。
 */
export async function snapshotChapter(
  chapter: Pick<ChapterRow, 'id' | 'projectId' | 'index'>,
  content: string,
  reason: string,
): Promise<boolean> {
  return (await takeSnapshot(chapter, content, reason)) !== null
}

/**
 * 同上，但把落库的那一行返回。
 * 批量替换要「整批回滚到替换前」，就得记住每一章那一条快照的 id ——
 * 靠时间戳去猜是最脆的写法（同一毫秒可能有多条）。
 */
export async function takeSnapshot(
  chapter: Pick<ChapterRow, 'id' | 'projectId' | 'index'>,
  content: string,
  reason: string,
): Promise<SnapshotRow | null> {
  if (!chapter.id || !content.trim()) return null
  // 和最新一版内容相同就没有信息量，存了只会把有用的历史挤出去（连按 Ctrl+S 会走到这里）。
  // 只比正文快照：细纲页往同一张表写 kind='plan' 的摘要版，那种 content 不是正文，
  // 拿它当基准会让正文快照出现重复条目（P0：历史列表混进细纲摘要）。
  const top = (await listSnapshots(chapter.id))[0]
  if (top && top.content === content) return null
  // 人主动要留一版的时刻不能被去抖吃掉；机器自己触发的才需要压频次
  const human = reason === '恢复前' || reason === '手动保存前' || reason === 'AI 改写前'
    || reason === '冲突覆盖前留底' || reason === '批量替换前'
  if (!human) {
    const last = await latestAt(chapter.id)
    if (last && Date.now() - last < MIN_GAP) return null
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
  const id = await db.snapshots.add(row)
  await pruneSnapshots(chapter.id)
  return { ...row, id }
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
  const ids = planPrune(rows)
  if (ids.length) await db.snapshots.bulkDelete(ids)
}

/** 「清理自动存档」按钮：只清机器留的，手动/危险的那两桶一根汗毛都不动 */
export async function clearOldAutoSnapshots(chapterId: ID, days = 30): Promise<number> {
  const rows = await listSnapshots(chapterId)
  const cut = Date.now() - days * DAY
  const ids = rows.filter((r) => bucketOf(r.reason) === 'auto' && r.at < cut).map((r) => r.id!)
  if (ids.length) await db.snapshots.bulkDelete(ids)
  return ids.length
}

/** 删章时一起清掉，别让快照在库里孤着 */
export async function dropSnapshots(chapterId: ID): Promise<void> {
  await db.snapshots.where('chapterId').equals(chapterId).delete()
}
