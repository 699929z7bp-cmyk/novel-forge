/**
 * 单章字数区间带（第 10 批 E-5）。
 *
 * 平台后台的常见区间是 2000–4000 字/章。目标条回答的是「离我自己定的目标还有多远」，
 * 区间带回答的是「这一章在平台眼里算不算一章」—— 两个问题不一样，所以不合并成一条。
 */

export const BAND_LO = 2000
export const BAND_HI = 4000

export type BandState = 'short' | 'ok' | 'long'

export interface BandReading {
  state: BandState
  label: string
  /** 指针位置（0–1）。画布右边留到 1.5 倍上限，超长章指针不会一上来就贴死右端 */
  pct: number
  /** 区间在画布上的起止（0–1），画那截淡色的「合规带」 */
  loPct: number
  hiPct: number
  lo: number
  hi: number
}

export function wordBand(words: number, lo = BAND_LO, hi = BAND_HI): BandReading {
  const n = Number.isFinite(words) && words > 0 ? words : 0
  const max = hi * 1.5
  const at = (v: number) => Math.max(0, Math.min(1, v / max))
  const state: BandState = n < lo ? 'short' : n > hi ? 'long' : 'ok'
  const label = state === 'short' ? '偏短' : state === 'long' ? '偏长' : '区间内'
  return { state, label, pct: at(n), loPct: at(lo), hiPct: at(hi), lo, hi }
}
