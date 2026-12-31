import type { BenchmarkSnapshot } from '../db/types'
import { todayISO } from './marketSignal'

/**
 * 名次历史：每次刷新名次 / 导入榜单时按天记一条，回答「近 7 天升了还是掉了」。
 *
 * 三条口径：
 * ① 按天记，同一本书同一天多次刷新只留最后一次（同一天里抖两下不算趋势）。
 * ② 只留 30 天：再长也没人看，还会把本机库养胖；更早的在写入时顺手删掉。
 * ③ 本机表：不进备份、不随书同步。换台机器从当下重新累积 —— 名次是平台当下的，
 *    搬过去一段旧的名次只会误导。
 */

/** 保留天数：写入时按这个裁 */
export const SNAPSHOT_KEEP_DAYS = 30
/** 「近 7 天」的口径：趋势比较的时间窗 */
export const TREND_WINDOW_DAYS = 7

/** YYYY-MM-DD 加减天数；用本地日期拼，不引时区 */
export function shiftISO(iso: string, days: number): string {
  const [y, m, d] = (iso || todayISO()).split('-').map(Number)
  const t = new Date(y, (m || 1) - 1, d || 1)
  t.setDate(t.getDate() + days)
  const mm = String(t.getMonth() + 1).padStart(2, '0')
  const dd = String(t.getDate()).padStart(2, '0')
  return `${t.getFullYear()}-${mm}-${dd}`
}

/** 早于这个日期的快照可以删了 */
export function snapshotCutoff(today: string, keepDays = SNAPSHOT_KEEP_DAYS): string {
  return shiftISO(today, -keepDays)
}

export interface SnapshotEntry {
  sourceBookId?: string
  source?: string
  board?: string
  position?: number
}

/** 把「刚拉到的榜单名次」整理成待写入行；没有 ID 或名次的不记（记了也只是噪声） */
export function snapshotsFor(
  projectId: number,
  date: string,
  entries: SnapshotEntry[],
  createdAt: number,
): BenchmarkSnapshot[] {
  const out: BenchmarkSnapshot[] = []
  const seen = new Set<string>()
  for (const e of entries) {
    const id = (e.sourceBookId ?? '').trim()
    const pos = Math.round(Number(e.position) || 0)
    if (!id || pos <= 0) continue
    // 同一次写入里同一本只留一条：一次刷新里重复的 ID 是上游数据的问题
    if (seen.has(id)) continue
    seen.add(id)
    out.push({
      projectId,
      date,
      sourceBookId: id,
      source: e.source ?? '',
      board: e.board ?? '',
      position: pos,
      createdAt,
    })
  }
  return out
}

export interface RankTrend {
  /** 7 天前的名次；这几天才开始记的没有 */
  base?: number
  /** 最新名次 */
  current: number
  /** base - current：正数 = 名次上升（数字变小） */
  delta?: number
  /** 第一份快照就在这几天里 —— 「本周新上榜」 */
  isNew: boolean
  /** 最早一份快照的日期 */
  since: string
}

/**
 * 一本书的近 7 天趋势。
 * 没有 base 有两种情况：刚收录、或者收录还不到 7 天；前者不该被说成「上升 0 名」，
 * 所以 delta 直接不给，页面按 isNew / 无历史 分开说。
 */
export function trendOf(
  snaps: BenchmarkSnapshot[],
  sourceBookId: string,
  today: string,
  windowDays = TREND_WINDOW_DAYS,
): RankTrend | null {
  const mine = (snaps ?? [])
    .filter((s) => s.sourceBookId === sourceBookId && s.position > 0)
    .sort((a, b) => (a.date === b.date ? a.createdAt - b.createdAt : a.date < b.date ? -1 : 1))
  if (!mine.length) return null
  const current = mine[mine.length - 1].position
  const since = mine[0].date
  const cutoff = shiftISO(today, -windowDays)
  // 7 天前的基准：不晚于 cutoff 的最后一条
  const baseRow = [...mine].reverse().find((s) => s.date <= cutoff)
  const isNew = since > cutoff
  if (!baseRow) return { current, isNew, since }
  const base = baseRow.position
  return { base, current, delta: base - current, isNew, since }
}

export interface WeekDigest {
  up: number
  down: number
  flat: number
  /** 本周第一次出现（7 天内新收 / 新上榜） */
  fresh: number
  /** 有快照的书本数 */
  books: number
}

/** 台账顶部的一句汇总：只在有历史时才显示，没有就什么都不说 */
export function weekDigest(
  snaps: BenchmarkSnapshot[],
  today: string,
  windowDays = TREND_WINDOW_DAYS,
): WeekDigest {
  const ids = [...new Set((snaps ?? []).map((s) => s.sourceBookId).filter(Boolean))]
  const out: WeekDigest = { up: 0, down: 0, flat: 0, fresh: 0, books: ids.length }
  const cutoff = shiftISO(today, -windowDays)
  for (const id of ids) {
    const t = trendOf(snaps, id, today, windowDays)
    if (!t) continue
    if (t.since > cutoff && t.isNew) {
      out.fresh += 1
      continue
    }
    if (t.delta == null) continue
    if (t.delta > 0) out.up += 1
    else if (t.delta < 0) out.down += 1
    else out.flat += 1
  }
  return out
}

/** 一句话：给 title / 卡片视图用，不含标点陷阱 */
export function trendText(t: RankTrend, windowDays = TREND_WINDOW_DAYS): string {
  if (t.isNew) return `${windowDays} 天内第一次记到（第 ${t.current} 名）`
  if (t.delta == null) return `还没有 ${windowDays} 天前的名次可比（现在第 ${t.current} 名）`
  if (t.delta === 0) return `${windowDays} 天没变（第 ${t.current} 名）`
  return `${windowDays} 天前第 ${t.base} 名 → 现在第 ${t.current} 名（${t.delta > 0 ? '升' : '降'} ${Math.abs(t.delta)}）`
}
