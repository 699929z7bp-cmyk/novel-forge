import type { BenchmarkRow, Project } from '../db/types'

/* ---------------- 2.1 题材信号 ---------------- */

export type SignalKind = 'window' | 'red' | 'blue' | 'normal' | 'na'

export interface SignalResult {
  kind: SignalKind
  label: string
  tone: 'brand' | 'warn' | 'danger' | 'neutral'
  reasons: string[]
  advice: string
}

export function classifySignal(s: {
  sameGenreInTop50: number
  topAvgWords: number
  newInRank90d: number
}): SignalResult {
  const { sameGenreInTop50, topAvgWords, newInRank90d } = s
  const reasons: string[] = []
  if (sameGenreInTop50 > 0) reasons.push(`分类榜前 50 名里同题材 ${sameGenreInTop50} 本（${((sameGenreInTop50 / 50) * 100).toFixed(0)}%）`)
  if (topAvgWords > 0) reasons.push(`头部作品平均 ${topAvgWords} 万字`)
  if (newInRank90d > 0) reasons.push(`近 90 天新书榜跑出 ${newInRank90d} 本`)

  // 三个信号全是 0：这是「还没采到数」，不是「没人写」。判成蓝海会让人以为捡到机会
  const sampled = sameGenreInTop50 > 0 || topAvgWords > 0 || newInRank90d > 0
  if (!sampled) {
    return {
      kind: 'na',
      label: '数据不足',
      tone: 'neutral',
      reasons,
      advice: '三个信号一个都没填，判断不了。先抄一份分类榜前 50 的题材和字数进来，再看。',
    }
  }
  if (newInRank90d >= 3) {
    return {
      kind: 'window',
      label: '窗口期',
      tone: 'brand',
      reasons,
      advice:
        newInRank90d > 5
          ? '窗口已经被很多人发现了，竞争在加速。要进就现在进，别等下一本。'
          : '真正的机会窗口，通常持续 6–12 个月。这是唯一值得抢的信号。',
    }
  }
  if (sameGenreInTop50 >= 25 && topAvgWords >= 100) {
    return {
      kind: 'red',
      label: '红海',
      tone: 'warn',
      reasons,
      advice: '能进，但必须带变量。没有一句能说清的差异化，进去就是分母。',
    }
  }
  if (sameGenreInTop50 <= 2) {
    return {
      kind: 'blue',
      label: '蓝海（存疑）',
      // 存疑是「别当机会」的提醒，不是红灯；用 amber，别和 danger 混
      tone: 'warn',
      reasons,
      advice: '前 50 名几乎没有，九成是没人看，不是机会。先找 3 本同类，确认有读者。',
    }
  }
  return {
    kind: 'normal',
    label: '常规',
    tone: 'neutral',
    reasons,
    advice: '没有明显窗口也没有明显红海。回到卖点：能不能一句话说清差异。',
  }
}

/* ---------------- 2.2 对标表读数 ---------------- */

export function median(xs: number[]): number {
  if (!xs.length) return 0
  const a = [...xs].sort((x, y) => x - y)
  const m = Math.floor(a.length / 2)
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2
}

export interface BenchmarkStats {
  count: number
  medianFirstOrder: number
  maxFirstOrder: number
  tenthFirstOrder: number
  deadRate: number
  medianWords: number
  medianDaily: number
  /** 是否有任何一本填了首订。全 0 是「没采到首订」，不是「首订低」，不做全职判断 */
  hasFirstOrder: boolean
  /** 首订中位数 ≥ 300 才算能全职；样本不足时这个结论不成立，看 sampleEnough */
  fullTimeSafe: boolean
  /** 样本 ≥10 本，中位数/第10名/全职判断才成立；不足只做参考，不下结论 */
  sampleEnough: boolean
}

/** 全职判断的最小样本量：少于这个数，中位数是噪声，不下全职结论 */
export const SAMPLE_MIN = 10

export function benchmarkStats(rows: BenchmarkRow[]): BenchmarkStats {
  const orders = rows.map((r) => r.firstOrder).filter((n) => n > 0)
  const words = rows.map((r) => r.words).filter((n) => n > 0)
  const daily = rows.map((r) => r.dailyWords).filter((n) => n > 0)
  const sortedOrders = [...orders].sort((a, b) => b - a)
  const dead = rows.filter((r) => r.status === '断更').length
  const m = median(orders)
  const sampleEnough = rows.length >= SAMPLE_MIN
  return {
    count: rows.length,
    medianFirstOrder: m,
    maxFirstOrder: sortedOrders[0] ?? 0,
    // 不足 10 本没有「第 10 名」，返回 0 会被文案说成「第10名只有0」，是伪影
    tenthFirstOrder: sampleEnough ? sortedOrders[9] ?? 0 : 0,
    deadRate: rows.length ? dead / rows.length : 0,
    medianWords: median(words),
    medianDaily: median(daily),
    hasFirstOrder: orders.length > 0,
    // 样本不足不产出全职结论；够样本才比 300
    fullTimeSafe: sampleEnough && m >= 300,
    sampleEnough,
  }
}

/* ---------------- 2.4 同质化 ---------------- */

export type Level = 'na' | 'safe' | 'warn' | 'danger'

export const LEVEL_TEXT: Record<Level, string> = {
  na: '无数据',
  safe: '安全',
  warn: '注意',
  danger: '危险',
}

export const LEVEL_TONE: Record<Level, 'muted' | 'brand' | 'warn' | 'danger'> = {
  na: 'muted',
  safe: 'brand',
  warn: 'warn',
  danger: 'danger',
}

export interface Homogeneity {
  tagAvg: number
  tagLevel: Level
  tagSample: number
  pitchClash: number
  pitchLevel: Level
  /** 卖点「标过没标」：只有存过补录（manual）的行才算标过，没标的行不能进分母 */
  pitchSample: number
  openingCount: number
  openingLevel: Level
  /** 开篇标过的本数：没写开篇桥段的对标不能算「不撞车」，只能算「没标」 */
  openingSample: number
  worst: Level
}

export function homogeneity(project: Project, rows: BenchmarkRow[]): Homogeneity {
  // 旧数据可能没有 tags 字段：这里兜底成空数组，缺字段不该让整页白屏
  const withTags = rows.filter((r) => (r.tags ?? []).length > 0)
  const tagAvg =
    withTags.length === 0
      ? 0
      : withTags.reduce(
          (sum, r) => sum + (r.tags ?? []).filter((t) => (project.tags ?? []).includes(t)).length,
          0,
        ) / withTags.length

  const tagLevel: Level =
    withTags.length === 0 ? 'na' : tagAvg >= 4 ? 'danger' : tagAvg >= 3 ? 'warn' : 'safe'

  const pitchClash = rows.filter((r) => r.pitchClash).length
  // 分母是「标过的本数」而不是台账全量：20 本里只标过 2 本，写「1 本 / 20 本」等于把没标的算成不撞车
  const pitchSample = rows.filter((r) => r.manual === true).length
  const pitchLevel: Level = pitchSample === 0 ? 'na' : pitchClash >= 5 ? 'danger' : pitchClash >= 3 ? 'warn' : 'safe'

  const openingRows = rows.filter((r) => (r.opening ?? '').trim().length > 0)
  const openingSample = openingRows.length
  const openingCount = project.opening ? openingRows.filter((r) => r.opening === project.opening).length : 0
  const openingLevel: Level =
    !project.opening || openingSample === 0
      ? 'na'
      : openingCount >= 10
        ? 'danger'
        : openingCount >= 5
          ? 'warn'
          : 'safe'

  const order: Level[] = ['safe', 'warn', 'danger']
  const worst = [tagLevel, pitchLevel, openingLevel].reduce<Level>(
    (acc, cur) => (order.indexOf(cur) > order.indexOf(acc) ? cur : acc),
    'safe',
  )

  return {
    tagAvg: Math.round(tagAvg * 10) / 10,
    tagLevel,
    tagSample: withTags.length,
    pitchClash,
    pitchLevel,
    pitchSample,
    openingCount,
    openingLevel,
    openingSample,
    worst: [tagLevel, pitchLevel, openingLevel].every((l) => l === 'na') ? 'na' : worst,
  }
}
