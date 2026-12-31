import type { SignalRow } from '../db/types'
import type { Level } from './verify'

/** 采样窗口：分类榜前 50 名。verify.ts 的判读也按「前 50」说话，改这里就是改全站口径 */
export const SIGNAL_WINDOW = 50

export interface SignalInput {
  /** 分类榜前 50 里同题材本数（0–50） */
  sameGenreInTop50: number
  /** 前 50 头部作品平均字数（万字） */
  topAvgWords: number
  /** 近 90 天新书榜里跑出来的同题材数（榜单接口没有上架时间，只能手填） */
  newInRank90d: number
}

/** 空采样：三项全 0。classifySignal 会把全 0 判成「数据不足」，不是「蓝海」 */
export const EMPTY_SIGNAL: SignalInput = { sameGenreInTop50: 0, topAvgWords: 0, newInRank90d: 0 }

/** 库里的采样行 → 判读入参；缺字段按 0 算，不把旧数据的脏值带进结论 */
export function signalInput(row?: SignalRow | null): SignalInput {
  if (!row) return EMPTY_SIGNAL
  const int = (n: unknown) => Math.max(0, Math.round(Number(n) || 0))
  return {
    sameGenreInTop50: int(row.sameGenreInTop50),
    topAvgWords: int(row.topAvgWords),
    newInRank90d: int(row.newInRank90d),
  }
}

/** 最新一条采样：按 sampleDate 比（YYYY-MM-DD 可直接字典序），同一天取后写入的那条 */
export function latestSignal(rows?: SignalRow[] | null): SignalRow | null {
  if (!rows?.length) return null
  return [...rows].sort((a, b) => {
    if (a.sampleDate !== b.sampleDate) return a.sampleDate < b.sampleDate ? 1 : -1
    return (b.updatedAt ?? 0) - (a.updatedAt ?? 0)
  })[0]
}

/**
 * 用当前榜单算两项：前 50 里同题材几本、头部平均字数。
 * 只数前 SIGNAL_WINDOW 条；命中按标签求交（项目标签为空时同题材记 0 本，不猜）。
 */
export function sampleFromBoard(
  entries: { words?: number; tags?: string[] }[],
  projectTags: string[],
): { sameGenreInTop50: number; topAvgWords: number; sampled: number } {
  const win = (entries ?? []).slice(0, SIGNAL_WINDOW)
  const want = new Set((projectTags ?? []).map((t) => t.trim()).filter(Boolean))
  let hit = 0
  const words: number[] = []
  for (const e of win) {
    const w = Number(e?.words) || 0
    if (w > 0) words.push(w)
    if (!want.size) continue
    if ((e?.tags ?? []).some((t) => want.has(String(t).trim()))) hit++
  }
  const avg = words.length ? Math.round(words.reduce((s, n) => s + n, 0) / words.length) : 0
  return { sameGenreInTop50: hit, topAvgWords: avg, sampled: win.length }
}

/** 采样说明：写进 signals.note，过几天回来看不用再猜这份数是哪来的 */
export function signalNote(s: SignalInput): string {
  const parts: string[] = []
  if (s.sameGenreInTop50 > 0) parts.push(`前 ${SIGNAL_WINDOW} 同题材 ${s.sameGenreInTop50} 本`)
  if (s.topAvgWords > 0) parts.push(`头部平均 ${s.topAvgWords} 万字`)
  if (s.newInRank90d > 0) parts.push(`近 90 天新书入榜 ${s.newInRank90d} 本`)
  return parts.length ? parts.join('；') : '未采到数（三项全 0）'
}

/**
 * 表格里的紧凑热度：「本月月票 12,000+」→「月票 12,000+」。
 * 100px 的列宽放不下「本月」这种时间前缀，完整文案留在 title 里，鼠标悬停还是原句。
 */
export function hotShort(hot?: string | null): string {
  // 只留第一段主指标：「本月月票 12.0万 · 累计收藏 30万」→「月票 12.0万」。
  // 两段并排会把 98px 的热度列撑成三行，第二段（收藏 / 追读）留在 title 里。
  const first = String(hot ?? '').split(/[·|｜]/)[0] ?? ''
  return first
    .replace(/^(本月|本周|上周|今日|昨日|今天|昨天|累计|近\s*\d+\s*[日天周])/, '')
    .trim()
}

/** 本地日期 YYYY-MM-DD：采样按天记，不跟时区错位 */
export function todayISO(d: Date = new Date()): string {
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

const HOMO_ADVICE: Record<Level, string> = {
  na: '还没有可比的记录：给对标书勾上「卖点撞车」、填上开篇桥段，或者先在选题页写好你的题材标签。',
  safe: '标签和卖点都没撞上：差异已经看得出来，接着写。',
  warn: '有一点撞：至少有一项重复得明显，动手前先想清「一句话能说清的差异」是什么。',
  danger: '撞得很重：读者会把你的书当成这几本里的又一本。先换卖点或换开篇，再谈题材。',
}

/** 同质化三灯里最差那档 → 一句话结论（页面只给一句，不摆三句正确废话） */
export function homoAdvice(level: Level): string {
  return HOMO_ADVICE[level] ?? HOMO_ADVICE.na
}
