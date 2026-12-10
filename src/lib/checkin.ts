/**
 * 打卡日历（纯函数）
 *
 * 基于运营台账的记字日期与字数，生成最近 N 周的日历网格：每天一格、按字数
 * 分四档深浅；另算活跃天数与最长连续记字天数。当前连续天数复用 opsStats.streak，
 * 这里不重复实现。
 */

export type CheckinLevel = 0 | 1 | 2 | 3 | 4

export interface CheckinDay {
  date: string
  words: number
  level: CheckinLevel
  filled: boolean
}

export interface CheckinGrid {
  /** 正序，长度 = weeks × 7；未记字的格子 level=0 */
  days: CheckinDay[]
  /** 记字天数（filled 计数） */
  activeDays: number
  /** 最长连续记字天数 */
  bestStreak: number
}

export interface CheckinRow {
  date: string
  words: number
}

/** 字数分档：0 未记；1–4 由低到高 */
export function levelOf(words: number): CheckinLevel {
  if (words <= 0) return 0
  if (words < 500) return 1
  if (words < 1500) return 2
  if (words < 3000) return 3
  return 4
}

function parse(d: string): Date {
  const [y, m, dd] = d.split('-').map(Number)
  return new Date(y, m - 1, dd)
}

function fmt(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`
}

function addDays(d: Date, n: number): Date {
  const x = new Date(d)
  x.setDate(x.getDate() + n)
  return x
}

function diffDays(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / 864e5)
}

/** 生成最近 weeks 周的打卡网格；today 取本地日期 YYYY-MM-DD */
export function checkinGrid(rows: CheckinRow[], today: string, weeks = 12): CheckinGrid {
  const byDate = new Map(rows.map((r) => [r.date, r.words]))
  const total = Math.max(0, weeks) * 7

  const end = parse(today)
  const start = addDays(end, -(total - 1))
  const days: CheckinDay[] = []
  for (let d = new Date(start); d <= end; d = addDays(d, 1)) {
    const key = fmt(d)
    const words = byDate.get(key) ?? 0
    days.push({ date: key, words, level: levelOf(words), filled: words > 0 })
  }

  // 最长连续记字：日期排序后相邻差一天则续段，否则重开
  const dates = [...byDate.keys()].sort()
  let best = 0
  let cur = 0
  let prev: Date | null = null
  for (const k of dates) {
    const d = parse(k)
    if (prev && diffDays(prev, d) === 1) cur += 1
    else cur = 1
    if (cur > best) best = cur
    prev = d
  }

  return { days, activeDays: days.filter((d) => d.filled).length, bestStreak: best }
}
