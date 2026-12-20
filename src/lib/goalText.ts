/**
 * 目标字数的展示口径。
 *
 * 三件事分清楚，以前混在一个 Math.min(100, pct) 里：
 * - 进度条必须封顶 100%（溢出会撑破布局），这是视觉；
 * - 文案不能说谎：2600/2000 是 130%，不是「100%」；
 * - 200% 以上「250%」这种数字已经没用了，说「已超 3,000 字」作者才有感觉。
 *
 * 未满 100% 时用 floor：1999/2000 显示 99%，不能因为四舍五入提前报 100%。
 */
export interface GoalReading {
  /** 真实百分比，可以超过 100 */
  rawPct: number
  /** 进度条用的百分比，封顶 100 */
  barPct: number
  /** 是否已超目标 */
  over: boolean
  /** 底栏文案：'' | '130%' | '已超 3,000 字' */
  label: string
}

export function goalReading(words: number, target: number | null | undefined): GoalReading {
  const t = typeof target === 'number' && Number.isFinite(target) ? target : 0
  const w = typeof words === 'number' && Number.isFinite(words) && words > 0 ? words : 0
  if (t <= 0) return { rawPct: 0, barPct: 0, over: false, label: '' }
  const rawPct = (w / t) * 100
  const label = rawPct > 200
    ? `已超 ${(w - t).toLocaleString()} 字`
    : `${rawPct < 100 ? Math.floor(rawPct) : Math.round(rawPct)}%`
  return { rawPct, barPct: Math.min(100, rawPct), over: rawPct > 100, label }
}
