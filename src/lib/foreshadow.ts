/**
 * 伏笔簿的口径真源。
 *
 * 以前「逾期」在两页各算各的：伏笔簿拿全部章节（含只有细纲没正文的章）的最大章号，
 * 总览拿真正写了正文的最后一章。结果排了 60 章细纲、正文写到 20 章时，
 * 计划第 30 章回收的伏笔在伏笔簿里「逾期 10 章」，在总览里却一条没逾期。
 *
 * 这里统一按总览的口径：**当前写到的章号 = 有正文的章里最大的 index**。
 * 页面、统计、导出共用这一份，别再各写一遍。
 */
import type { ChapterRow, ForeshadowRow } from '../db/types'
import { countWords } from './rules'

export type ForeshadowState = 'resolved' | 'late' | 'open'

/** 伏笔簿的四个筛选页签；状态页签与纯函数状态共用同一套词 */
export type Filter = ForeshadowState | 'all'

/** 当前写到的章号：只认有正文的章，细纲排到哪儿不算数 */
export function writtenProgress(chapters: ChapterRow[]): number {
  let max = 0
  for (const c of chapters) {
    if (countWords(c.content) > 0 && c.index > max) max = c.index
  }
  return max
}

/** 一条伏笔的状态：回收了 / 过了回收章还没收 / 还等着 */
export function foreshadowState(f: ForeshadowRow, progress: number): ForeshadowState {
  if (f.resolved) return 'resolved'
  if (f.planChapter != null && f.planChapter <= progress) return 'late'
  return 'open'
}

/** 逾期了多少章（未逾期返回 0） */
export function overdueBy(f: ForeshadowRow, progress: number): number {
  if (f.resolved || f.planChapter == null) return 0
  return Math.max(0, progress - f.planChapter)
}

export interface ForeshadowCounts {
  all: number
  open: number
  late: number
  resolved: number
  /** 未回收但没定回收章的条数 */
  missingPlan: number
}

export function foreshadowCounts(rows: ForeshadowRow[], progress: number): ForeshadowCounts {
  let open = 0
  let late = 0
  let resolved = 0
  let missingPlan = 0
  for (const f of rows) {
    const s = foreshadowState(f, progress)
    if (s === 'resolved') resolved += 1
    else if (s === 'late') late += 1
    else open += 1
    if (!f.resolved && f.planChapter == null) missingPlan += 1
  }
  return { all: rows.length, open, late, resolved, missingPlan }
}

/**
 * 一章里挤了几条待回收伏笔：一次遍历，别用 forEach 里套 filter（1000 条 = 100 万次比较）。
 * 只数还没回收且定了章的——已回收的已经不占未来的位置了。
 */
export function crowdedByChapter(rows: ForeshadowRow[], threshold = 3): Map<number, number> {
  const n = new Map<number, number>()
  for (const f of rows) {
    if (f.resolved || f.planChapter == null) continue
    n.set(f.planChapter, (n.get(f.planChapter) ?? 0) + 1)
  }
  for (const [ch, count] of n) if (count < threshold) n.delete(ch)
  return n
}

/** 最近的回收章（未回收、已排章里最小章号） */
export function nearestPlanChapter(rows: ForeshadowRow[]): number | null {
  let min: number | null = null
  for (const f of rows) {
    if (f.resolved || f.planChapter == null) continue
    if (min == null || f.planChapter < min) min = f.planChapter
  }
  return min
}

/** 状态排序权重：逾期先、未排章次之、已回收沉底 */
export function rankOf(f: ForeshadowRow, progress: number): number {
  const s = foreshadowState(f, progress)
  return s === 'late' ? 0 : s === 'open' ? 1 : 2
}

/** 伏笔状态文案（折叠条 / 导出共用） */
export function stateLabel(state: ForeshadowState): string {
  return state === 'resolved' ? '已回收' : state === 'late' ? '已逾期' : '未回收'
}
