/**
 * 三线对照的口径真源（0.1.87）。
 *
 * 大纲页讲卷，年表页讲历史节点，伏笔簿讲线索 —— 三份数据各自成页，谁也看不见谁。
 * 作者真正要回答的问题是横向的：「这一卷里埋了几条伏笔、收了几条、年表上有没有节点撞在卷末高潮上」。
 * 那个问题只有把三条线摆在同一条章号轴上才答得出来。
 *
 * 这里只做「把数据摆到轴上」，不碰 React、不碰存储：
 *   · 轴的范围 = 卷的章区间 / 年表披露章 / 伏笔埋设与回收章 / 已有章数，取最大值；
 *   · **没章号的东西不上轴**。摆上去就要给坐标，编一个坐标比承认「不知道」更糟 ——
 *     所以未标章的卷、未挂章的年表节点、未记埋设章的伏笔，一律单独计数、单独列，不画进线里。
 *   · 章号 1 是轴起点而不是 0：作者心里的第一章就是 1，画成 0 会让人以为少了一章。
 */
import type { ChapterRow, ForeshadowRow, ID, TimelineRow, VolumeRow } from '../db/types'

export type LaneKind = 'vol' | 'pin' | 'setup'

/** 摆进轴里的一段：伏笔是区间，卷是区间，年表是零长点 */
export interface LaneSpan {
  id: ID | number
  label: string
  from: number
  to: number
  kind: LaneKind
  /** 伏笔专用：已回收 / 已逾期 / 未回收；卷与年表为空串 */
  state: 'resolved' | 'late' | 'open' | ''
  /** 悬停说明（时间锚点、卷目标这类一句话），空串表示没有 */
  hint: string
}

export interface AxisInput {
  volumes: VolumeRow[]
  timeline: TimelineRow[]
  foreshadows: ForeshadowRow[]
  chapters: ChapterRow[]
}

/** 横轴右端。全空时返回 1，避免除零 */
export function axisMax(input: AxisInput): number {
  let max = 0
  for (const v of input.volumes) {
    if (v.toChapter != null && v.toChapter > max) max = v.toChapter
    if (v.fromChapter != null && v.fromChapter > max) max = v.fromChapter
  }
  for (const t of input.timeline) {
    if (t.chapter != null && t.chapter > max) max = t.chapter
  }
  for (const f of input.foreshadows) {
    if (f.planChapter != null && f.planChapter > max) max = f.planChapter
    if (f.plantChapter != null && f.plantChapter > max) max = f.plantChapter
    if (f.resolvedChapter != null && f.resolvedChapter > max) max = f.resolvedChapter
  }
  for (const c of input.chapters) {
    if (c.index > max) max = c.index
  }
  return max > 0 ? max : 1
}

/** 章号 → 百分比（0..100）。两端都夹住：手填的章号可能超出真实章数 */
export function pctOf(ch: number, max: number): number {
  if (max <= 1) return 0
  const p = ((ch - 1) / (max - 1)) * 100
  return p < 0 ? 0 : p > 100 ? 100 : p
}

/**
 * 轴刻度（C7）：只取 10 的整数倍，别出现 23 / 47 这种读不出整除感的数。
 *
 * 规矩：起点 1、终点 max 必在；中间按「max / 4 再抹到整十」取步长，
 * 所以 46 章 → 1 / 10 / 20 / 30 / 40 / 46，120 章 → 1 / 30 / 60 / 90 / 120。
 */
export function axisTicks(max: number): number[] {
  if (!(max > 1)) return max === 1 ? [1] : []
  const step = Math.max(10, Math.round(max / 4 / 10) * 10)
  const out = [1]
  for (let n = step; n < max; n += step) out.push(n)
  out.push(max)
  return [...new Set(out)]
}

/** 一段的左右边与宽度（百分比）。宽度最小 0.8%，否则一条「同一章埋同一章收」的伏笔会细到看不见 */
export function spanRect(from: number, to: number, max: number) {
  const a = pctOf(Math.min(from, to), max)
  const b = pctOf(Math.max(from, to), max)
  const width = Math.max(0.8, b - a)
  return { left: a, width: Math.min(width, 100 - a) }
}

const hasRange = (v: VolumeRow) => v.fromChapter != null && v.toChapter != null

export interface VolBand {
  id: ID | number
  index: number
  label: string
  from: number
  to: number
  left: number
  width: number
  hint: string
}

/** 卷带：只收两端都填了的卷。缺一端的卷认领不了任何章，画出来就是骗人 */
export function volumeBands(volumes: VolumeRow[], max: number): VolBand[] {
  return volumes
    .filter(hasRange)
    .map((v) => {
      const from = Math.min(Number(v.fromChapter), Number(v.toChapter))
      const to = Math.max(Number(v.fromChapter), Number(v.toChapter))
      const r = spanRect(from, to, max)
      return {
        id: v.id ?? 0,
        index: v.index,
        label: `卷 ${v.index}${v.title ? ` · ${v.title}` : ''}`,
        from,
        to,
        left: r.left,
        width: r.width,
        hint: v.goal || '',
      }
    })
    .sort((a, b) => a.from - b.from || a.index - b.index)
}

/** 没标章范围的卷数（不画进轴，只报数） */
export function volumesOffAxis(volumes: VolumeRow[]): number {
  return volumes.filter((v) => !hasRange(v)).length
}

export interface Pin {
  id: ID | number
  label: string
  ch: number
  left: number
  hint: string
  /** 披露章比前一个节点更早：倒叙披露（合法手法，只标一下，不报错） */
  flashback: boolean
}

/** 年表节点：只收挂了披露章的。按 order 排序后再判倒叙，与年表页那张轴同一口径 */
export function timelinePins(rows: TimelineRow[], max: number): Pin[] {
  const sorted = [...rows].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  let prev: number | null = null
  const out: Pin[] = []
  for (const r of sorted) {
    if (r.chapter == null) continue
    const flashback = prev != null && r.chapter < prev
    prev = r.chapter
    out.push({
      id: r.id ?? 0,
      label: r.name || '（未命名事件）',
      ch: r.chapter,
      left: pctOf(r.chapter, max),
      hint: [r.when, r.effect].filter(Boolean).join(' · '),
      flashback,
    })
  }
  return out
}

/** 没挂披露章的年表节点数 */
export function timelineOffAxis(rows: TimelineRow[]): number {
  return rows.filter((r) => r.chapter == null).length
}

export interface FsSpan {
  id: ID | number
  label: string
  from: number
  to: number
  left: number
  width: number
  state: 'resolved' | 'late' | 'open'
  hint: string
  /** 回收章是计划还是实际（已回收且有实收章 = 实际） */
  toIsActual: boolean
}

/**
 * 伏笔：从埋设章画到回收章。
 * 只画两头都有的 —— 只有一头时它不是一段区间，是「还不知道什么时候收」，
 * 单独列在下面，不猜另一端。回收章优先取实际回收章，没有才用计划章。
 */
export function foreshadowSpans(rows: ForeshadowRow[], progress: number, max: number): FsSpan[] {
  const out: FsSpan[] = []
  for (const f of rows) {
    if (f.plantChapter == null) continue
    const to = f.resolved && f.resolvedChapter != null ? f.resolvedChapter : f.planChapter
    if (to == null) continue
    const state = f.resolved ? 'resolved' : f.planChapter != null && f.planChapter <= progress ? 'late' : 'open'
    const r = spanRect(f.plantChapter, to, max)
    out.push({
      id: f.id ?? 0,
      label: clip(f.content, 18),
      from: f.plantChapter,
      to,
      left: r.left,
      width: r.width,
      state,
      hint: clip(f.content, 60),
      toIsActual: f.resolved && f.resolvedChapter != null,
    })
  }
  return out.sort((a, b) => a.from - b.from || a.to - b.to)
}

/** 缺一头、进不了轴的伏笔：埋了没收 / 连埋在哪都没记 */
export function foreshadowOffAxis(rows: ForeshadowRow[]): { noPlant: number; noEnd: number } {
  let noPlant = 0
  let noEnd = 0
  for (const f of rows) {
    if (f.plantChapter == null) noPlant += 1
    else {
      const to = f.resolved && f.resolvedChapter != null ? f.resolvedChapter : f.planChapter
      if (to == null) noEnd += 1
    }
  }
  return { noPlant, noEnd }
}

export interface VolLedger {
  id: ID | number
  index: number
  label: string
  from: number
  to: number
  /** 本卷区间内埋下的伏笔条数（埋设章落在 [from,to]） */
  setups: number
  /** 本卷区间内回收的条数（回收章落在 [from,to]，已回收按实收章、未回收按计划章） */
  echoes: number
  /** 本卷区间内的年表节点 */
  pins: number
  /** 埋在本卷、却排在本卷之后收的条数 —— 一列「欠账」 */
  carried: number
}

/**
 * 每卷一笔账。这是三线同屏真正要看的东西：
 * 卷三埋了 7 条只在本卷收了 1 条，剩下 6 条要在别处收 —— 不提前知道，写到卷五就慌。
 */
export function volLedger(input: AxisInput): VolLedger[] {
  const { volumes, timeline, foreshadows } = input
  const inRange = (ch: number | null | undefined, a: number, b: number) =>
    ch != null && ch >= a && ch <= b
  return volumes
    .filter(hasRange)
    .map((v) => {
      const from = Math.min(Number(v.fromChapter), Number(v.toChapter))
      const to = Math.max(Number(v.fromChapter), Number(v.toChapter))
      let setups = 0
      let echoes = 0
      let carried = 0
      for (const f of foreshadows) {
        if (inRange(f.plantChapter, from, to)) setups += 1
        const end = f.resolved && f.resolvedChapter != null ? f.resolvedChapter : f.planChapter
        if (inRange(end, from, to)) echoes += 1
        if (inRange(f.plantChapter, from, to) && end != null && end > to) carried += 1
      }
      const pins = timeline.filter((t) => inRange(t.chapter, from, to)).length
      return {
        id: v.id ?? 0,
        index: v.index,
        label: `卷 ${v.index}`,
        from,
        to,
        setups,
        echoes,
        pins,
        carried,
      }
    })
    .sort((a, b) => a.from - b.from || a.index - b.index)
}

/**
 * 一句话结论：挑「欠账最多」的那一卷说。
 * 都干净时说「三线都在轴上，没有卷欠着后面的账」—— 空着不解释，作者会以为没算。
 */
export function laneHeadline(ledger: VolLedger[]): string {
  if (ledger.length === 0) return '卷还没标章范围，三线摆不上轴 —— 先给每卷填起始章 / 结束章。'
  const worst = [...ledger].sort((a, b) => b.carried - a.carried)[0]
  if (worst.carried > 0) {
    return `卷 ${worst.index} 埋了 ${worst.setups} 条，本卷只收 ${worst.echoes} 条 —— 有 ${worst.carried} 条要在后面的卷里收。`
  }
  const total = ledger.reduce((n, v) => n + v.setups, 0)
  return `三条线都对上了：共埋 ${total} 条，每条都在本卷内收。`
}

/** 截断：图表里的标签是索引，不是全文 */
export function clip(text: string | null | undefined, n: number): string {
  const s = (text ?? '').replace(/\s+/g, ' ').trim()
  if (!s) return ''
  return s.length > n ? `${s.slice(0, n)}…` : s
}
