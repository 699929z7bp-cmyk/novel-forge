import type { ContractMode, ContractRow } from '../db/types'

/**
 * 合同 / 稿费 / 版权：纯函数部分。
 *
 * 只做三件事：算到期、算钱、算总量。不猜平台的结算规则 ——
 * 分成合同没有订阅数据就算不出收入，与其给个假数字，不如留空。
 */
export type ExpiryState = 'none' | 'ok' | 'soon' | 'expired'

/** 离到期还有几天；空日期返回 null，非法日期也返回 null（不返回 NaN） */
export function daysUntil(date: string, today: string): number | null {
  if (!date) return null
  const a = Date.parse(date + 'T00:00:00')
  const b = Date.parse(today + 'T00:00:00')
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null
  return Math.round((a - b) / 86400000)
}

/** 到期状态：60 天内算「快到期」，过期单列，未填不打扰 */
export function expiryState(date: string, today: string, soon = 60): ExpiryState {
  const d = daysUntil(date, today)
  if (d === null) return 'none'
  if (d < 0) return 'expired'
  if (d <= soon) return 'soon'
  return 'ok'
}

/** 千字稿费：按已写字数结，不按目标字数 —— 没写的字不该算钱 */
export function payByWords(words: number, perThousand: number): number {
  if (!Number.isFinite(words) || words <= 0) return 0
  if (!Number.isFinite(perThousand) || perThousand <= 0) return 0
  return Math.round((words / 1000) * perThousand)
}

/** 这条合同有没有「保底 / 买断」这笔确定的钱 */
export function hasGuarantee(mode: ContractMode): boolean {
  return mode === '保底' || mode === '买断' || mode === '保底+分成'
}

/** 汇总：确定能拿到的钱、按千字能结的钱、最近一条到期日 */
export function contractTotals(rows: ContractRow[], today: string): {
  guarantee: number
  byWords: number
  nearest: { date: string; state: ExpiryState } | null
} {
  let guarantee = 0
  let byWordsTotal = 0
  let nearest: { date: string; state: ExpiryState } | null = null
  for (const r of rows) {
    if (hasGuarantee(r.mode)) guarantee += Number(r.guarantee) || 0
    byWordsTotal += Number(r.perThousand) || 0
    const st = expiryState(r.copyrightUntil, today)
    if (st === 'expired' || st === 'soon') {
      if (!nearest || (daysUntil(r.copyrightUntil, today) ?? Infinity) < (daysUntil(nearest.date, today) ?? Infinity)) {
        nearest = { date: r.copyrightUntil, state: st }
      }
    }
  }
  return { guarantee, byWords: byWordsTotal, nearest }
}