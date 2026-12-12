import type { OpsDailyRow, RetentionRow } from '../db/types'

/** M5 阈值：都能在页面上改，不硬编码在计算里 */
export interface OpsConfig {
  /** 章间追读跌幅超过这个百分比 → 断崖 */
  cliffPct: number
  /** 存稿低于这个天数 → 预警 */
  bufferDays: number
}

export const DEFAULT_OPS: OpsConfig = { cliffPct: 20, bufferDays: 7 }

const DAY = 86400000

export function fmtDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export const todayStr = () => fmtDate(new Date())

function parseDate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y || 2026, (m || 1) - 1, d || 1)
}

function addDays(s: string, n: number): string {
  return fmtDate(new Date(parseDate(s).getTime() + n * DAY))
}

function daysBetween(a: string, b: string): number {
  return Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / DAY)
}

/* ---------------- 产能测算 ---------------- */

export interface CapacityInput {
  targetWords: number
  dailyWords: number
  /** 全书已写字数（草稿 + 定稿） */
  written: number
  /** 存稿字数（写完未发布，含系统外的存稿） */
  stockWords: number
  /** 每周休息几天 0–6 */
  restDays: number
  bufferDays: number
  today?: string
}

export interface Capacity {
  gap: number
  /** 纯写作天数 */
  workDays: number
  /** 含休息的日历天数 */
  calendarDays: number
  finishDate: string
  /** 存稿字数（写完未发布） */
  stockWords: number
  /** 存稿能撑几天 */
  stockDays: number
  /** ok = 有缓冲；warn = 缓冲不足；danger = 无存稿，写一章更一章 */
  risk: 'ok' | 'warn' | 'danger'
  progress: number
  /** 一周能出多少字 */
  perWeek: number
}

export function capacity(i: CapacityInput): Capacity | null {
  // 日更没设（0 或负数）：与其用 1 字/天推出几千年后的假日期，不如返回 null 让页面说「未设置」
  if (!Number.isFinite(i.dailyWords) || i.dailyWords <= 0) return null
  const daily = i.dailyWords
  const rest = Math.min(6, Math.max(0, i.restDays))
  const workPerWeek = 7 - rest
  const gap = Math.max(0, i.targetWords - i.written)
  const workDays = Math.ceil(gap / daily)
  const calendarDays = gap === 0 ? 0 : Math.ceil((workDays * 7) / workPerWeek)
  const today = i.today ?? todayStr()

  const stockWords = Math.max(0, i.stockWords)
  const stockDays = Math.floor(stockWords / daily)
  const risk: Capacity['risk'] =
    stockDays <= 0 ? 'danger' : stockDays < i.bufferDays ? 'warn' : 'ok'

  return {
    gap,
    workDays,
    calendarDays,
    finishDate: addDays(today, calendarDays),
    stockWords,
    stockDays,
    risk,
    progress: i.targetWords ? Math.min(1, i.written / i.targetWords) : 0,
    perWeek: daily * workPerWeek,
  }
}

/** 给定完本日期，反推需要多少日更 */
export function requiredDaily(gap: number, finishDate: string, restDays: number, today = todayStr()): number | null {
  const calendarDays = daysBetween(today, finishDate)
  if (!Number.isFinite(calendarDays) || calendarDays <= 0) return null
  const workDays = Math.floor((calendarDays * (7 - Math.min(6, Math.max(0, restDays)))) / 7)
  if (workDays <= 0) return null
  return Math.ceil(gap / workDays)
}

/** 不同日更档位下的完本日期，用来选一个现实的产能 */
export const DAILY_TIERS = [3000, 4000, 5000, 6000, 8000, 10000]

export function dailyPlans(i: CapacityInput): { daily: number; finishDate: string; perWeek: number }[] {
  return DAILY_TIERS.flatMap((daily) => {
    const c = capacity({ ...i, dailyWords: daily })
    return c ? [{ daily, finishDate: c.finishDate, perWeek: c.perWeek }] : []
  })
}

/* ---------------- 追读曲线 ---------------- */

export interface RetentionPoint {
  chapterNo: number
  reads: number
  /** 相对上一章的涨跌（-0.4 = 掉 40%），首章为 null */
  changePct: number | null
  cliff: boolean
}

export interface RetentionStats {
  points: RetentionPoint[]
  cliffs: RetentionPoint[]
  /** 完读率：末章 / 首章 */
  readThrough: number | null
  /** 掉得最狠的一章 */
  worst: RetentionPoint | null
  first: number
  last: number
  count: number
}

export function retentionStats(rows: RetentionRow[], cliffPct: number): RetentionStats {
  const sorted = [...rows].sort((a, b) => a.chapterNo - b.chapterNo)
  const points: RetentionPoint[] = sorted.map((r, idx) => {
    const prev = idx > 0 ? sorted[idx - 1].reads : 0
    const changePct = idx > 0 && prev > 0 ? (r.reads - prev) / prev : null
    return {
      chapterNo: r.chapterNo,
      reads: r.reads,
      changePct,
      cliff: changePct !== null && changePct <= -cliffPct / 100,
    }
  })
  const cliffs = points.filter((p) => p.cliff)
  const worst = points.reduce<RetentionPoint | null>(
    (acc, p) => (p.changePct !== null && (!acc || (p.changePct ?? 0) < (acc.changePct ?? 0)) ? p : acc),
    null,
  )
  const first = sorted.length ? sorted[0].reads : 0
  const last = sorted.length ? sorted[sorted.length - 1].reads : 0
  return {
    points,
    cliffs,
    readThrough: sorted.length > 1 && first > 0 ? last / first : null,
    worst,
    first,
    last,
    count: sorted.length,
  }
}

/* ---------------- 更新台账 ---------------- */

export interface OpsStats {
  days: number
  totalWords: number
  totalIncome: number
  /** 累计新增收藏（每日台账求和） */
  totalFavorites: number
  avgWords: number
  medianWords: number
  /** 实际日均 vs 计划日更的偏差（-0.2 = 少写 20%），无计划时为 null */
  planGapPct: number | null
  /** 从最近一天往前，连续有更新的天数 */
  streak: number
  last7AvgWords: number
  last7AvgReads: number
  bestDay: OpsDailyRow | null
}

function median(nums: number[]): number {
  if (!nums.length) return 0
  const s = [...nums].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

export function opsStats(rows: OpsDailyRow[], dailyWords: number): OpsStats {
  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date))
  const words = sorted.map((r) => r.words)
  const totalWords = words.reduce((a, b) => a + b, 0)
  const avgWords = sorted.length ? totalWords / sorted.length : 0

  let streak = 0
  for (let i = sorted.length - 1; i >= 0; i--) {
    const r = sorted[i]
    if (!r.words) break
    if (i < sorted.length - 1 && daysBetween(r.date, sorted[i + 1].date) !== 1) break
    streak++
  }

  const last7 = sorted.slice(-7)
  const bestDay = sorted.reduce<OpsDailyRow | null>((acc, r) => (!acc || r.words > acc.words ? r : acc), null)

  return {
    days: sorted.length,
    totalWords,
    totalIncome: sorted.reduce((a, r) => a + r.income, 0),
    totalFavorites: sorted.reduce((a, r) => a + (r.favorites ?? 0), 0),
    avgWords,
    medianWords: median(words),
    planGapPct: dailyWords ? avgWords / dailyWords - 1 : null,
    streak,
    last7AvgWords: last7.length ? last7.reduce((a, r) => a + r.words, 0) / last7.length : 0,
    last7AvgReads: last7.length ? last7.reduce((a, r) => a + r.reads, 0) / last7.length : 0,
    bestDay,
  }
}

/* ---------------- 今日待写 ---------------- */

export type TodayTone = 'brand' | 'warn' | 'danger' | 'neutral'

export interface TodayStatus {
  tone: TodayTone
  label: string
  /** 距今日目标还差的字数（达标 / 未设日更为 0） */
  gap: number
}

/** 超过这么多天没动笔，判为搁置 */
export const IDLE_LIMIT_DAYS = 3

/**
 * 今日待写状态：达标 / 还差多少字 / 搁置太久；日更没设就不判。
 * now 可注入，方便测试固定时间。
 */
export function todayStatus(i: {
  dailyWords: number
  todayWords: number
  lastWrite?: number | null
  now?: number
}): TodayStatus {
  const { dailyWords, todayWords, lastWrite } = i
  const now = i.now ?? Date.now()
  if (!Number.isFinite(dailyWords) || dailyWords <= 0) return { tone: 'neutral', label: '未设日更', gap: 0 }
  const gap = Math.max(0, Math.round(dailyWords - todayWords))
  if (todayWords >= dailyWords) return { tone: 'brand', label: '今日达标', gap: 0 }
  // 从没动笔过：既不是搁置，也不算差字。lastWrite 缺省不能落到 Infinity，
  // 否则一本刚建的新书会被报成「搁置 Infinity 天」。
  if (!lastWrite) return { tone: 'neutral', label: '未动笔', gap: 0 }
  const idle = now - lastWrite
  if (idle >= IDLE_LIMIT_DAYS * DAY) {
    return { tone: 'danger', label: `搁置 ${Math.floor(idle / DAY)} 天`, gap }
  }
  return { tone: 'warn', label: gap > 0 ? `还差 ${gap.toLocaleString()} 字` : '进行中', gap }
}

/* ---------------- 发布排期 ---------------- */

export type PlanTone = 'brand' | 'warn' | 'danger' | 'neutral'

export interface PlanStatus {
  tone: PlanTone
  label: string
  /** 距计划发布日还剩几天；负数 = 逾期天数 */
  daysLeft: number
}

/**
 * 单条发布排期的状态：已发布 / 逾期 / 临近 / 未来。
 * today 可注入，方便测试固定日期。
 */
export function planStatus(i: { published: boolean; date: string; today?: string }): PlanStatus {
  if (i.published) return { tone: 'brand', label: '已发布', daysLeft: 0 }
  const today = i.today ?? todayStr()
  const days = daysBetween(today, i.date)
  if (days < 0) return { tone: 'danger', label: `逾期 ${-days} 天`, daysLeft: days }
  if (days === 0) return { tone: 'warn', label: '今天发布', daysLeft: 0 }
  if (days <= 2) return { tone: 'warn', label: `临近 · 剩 ${days} 天`, daysLeft: days }
  return { tone: 'neutral', label: `剩 ${days} 天`, daysLeft: days }
}

/* ---------------- 周对比 ---------------- */

export interface WeekCompare {
  /** 近 7 天（含今天）字数 */
  thisWeek: number
  /** 前 7 天字数 */
  lastWeek: number
  /** 环比涨幅（-20 = 少 20%）；上周无记录时为 null，不硬算 */
  gapPct: number | null
}

/** 本周 = 近 7 天，上周 = 前 7 天；只认台账，没记的天按 0 计 */
export function weekCompare(rows: { date: string; words: number }[], today = todayStr()): WeekCompare {
  const [ty, tm, td] = today.split('-').map(Number)
  const todayMs = new Date(ty || 2026, (tm || 1) - 1, td || 1).getTime()
  const byDate = new Map(rows.map((r) => [r.date, r.words]))
  let thisWeek = 0
  let lastWeek = 0
  for (let i = 13; i >= 0; i--) {
    const date = fmtDate(new Date(todayMs - i * DAY))
    const w = byDate.get(date) ?? 0
    if (i >= 7) lastWeek += w
    else thisWeek += w
  }
  const gapPct = lastWeek > 0 ? Math.round(((thisWeek - lastWeek) / lastWeek) * 100) : null
  return { thisWeek, lastWeek, gapPct }
}