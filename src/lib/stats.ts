import { countWords } from './rules'

/**
 * 「这本书多少字」的唯一口径：正文去掉全部空白后的字符数。
 * 项目库卡片、总览统计都从这里取，别再各写一遍 reduce —— 口径一改只需改这里。
 */
export function wordsOf(chapters: ReadonlyArray<{ content?: string }>): number {
  let n = 0
  for (const c of chapters) n += countWords(c.content)
  return n
}

/** 按项目分组的字数：项目库用它填每本书的进度，和总览同一口径 */
export function wordsByProject(chapters: ReadonlyArray<{ projectId: number; content?: string }>): Map<number, number> {
  const map = new Map<number, number>()
  for (const c of chapters) map.set(c.projectId, (map.get(c.projectId) ?? 0) + countWords(c.content))
  return map
}

/* ---------------- 跨书分组与产能 ---------------- */

export type ProjectGroup = 'writing' | 'prep' | 'stalled' | 'done'

export const GROUP_LABEL: Record<ProjectGroup, string> = {
  writing: '在写',
  prep: '筹备',
  stalled: '搁置',
  done: '完结',
}

/** 多久没动笔算搁置：默认 14 天 */
export const STALL_DAYS = 14

/**
 * 项目分组（纯只读派生，不写库）：
 * - prep 筹备：还没有正文
 * - stalled 搁置：有过正文但久未动笔
 * - writing 在写：有正文且近期仍活跃
 *
 * 注意：旧的市场结论（verdict）不再参与分组。它只是方向页的一段历史记录，
 * 不能因为三个月前点过「不做」，就把一本正在写的书永久锁进「搁置」。
 */
export function projectGroup(input: {
  hasContent: boolean
  lastWrite: number
  finished?: boolean
  now?: number
  stallDays?: number
}): ProjectGroup {
  const { hasContent, lastWrite, finished } = input
  const now = input.now ?? Date.now()
  const stallDays = input.stallDays ?? STALL_DAYS
  // 人工标记完结优先于一切：写完的书不该被 14 天没动笔打成「搁置」和烂尾混
  if (finished) return 'done'
  if (!hasContent) return 'prep'
  const days = lastWrite > 0 ? Math.floor((now - lastWrite) / 864e5) : Infinity
  return days >= stallDays ? 'stalled' : 'writing'
}

const localMonth = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`

/** 台账日期 YYYY-MM 当月累计字数；month 不传取当前月，按本地时区归属 */
export function wordsInMonth(ops: ReadonlyArray<{ date: string; words: number }>, month?: string): number {
  const key = month ?? localMonth(new Date())
  let n = 0
  for (const o of ops) if (o.date.startsWith(key)) n += o.words
  return n
}

/** 题材分布：按 genreGroup 计数，空题材归为「未选题」，返回降序 */
export function genreDistribution(projects: ReadonlyArray<{ genreGroup?: string }>): { label: string; count: number }[] {
  const map = new Map<string, number>()
  for (const p of projects) {
    const label = (p.genreGroup ?? '').trim() || '未选题'
    map.set(label, (map.get(label) ?? 0) + 1)
  }
  return [...map.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count)
}

/* ---------------- 写作里程碑 ---------------- */

export type MilestoneKind = 'words' | 'chapters' | 'streak' | 'finish'

export interface Milestone {
  key: string
  kind: MilestoneKind
  label: string
  target: number
  reached: boolean
  /** 0..1，距目标的进度；已达成封顶 1 */
  progress: number
}

const WORD_TIERS = [10000, 50000, 100000, 300000]
const CHAPTER_TIERS = [10, 50, 100]
const STREAK_TIERS = [7, 30]

const fmtWords = (n: number) => (n >= 10000 ? `${Math.round(n / 10000)} 万字` : `${n.toLocaleString()} 字`)

export function milestones(input: { words: number; chapters: number; targetWords: number; streak: number }): Milestone[] {
  const out: Milestone[] = []
  for (const t of WORD_TIERS) {
    out.push({
      key: `words-${t}`,
      kind: 'words',
      label: fmtWords(t),
      target: t,
      reached: input.words >= t,
      progress: Math.min(1, input.words / t),
    })
  }
  for (const t of CHAPTER_TIERS) {
    out.push({
      key: `chapters-${t}`,
      kind: 'chapters',
      label: `${t} 章`,
      target: t,
      reached: input.chapters >= t,
      progress: Math.min(1, input.chapters / t),
    })
  }
  for (const t of STREAK_TIERS) {
    out.push({
      key: `streak-${t}`,
      kind: 'streak',
      label: `连更 ${t} 天`,
      target: t,
      reached: input.streak >= t,
      progress: Math.min(1, input.streak / t),
    })
  }
  // 完本档：按目标字数，没设目标就不出这一档
  if (input.targetWords > 0) {
    out.push({
      key: 'finish',
      kind: 'finish',
      label: '完本',
      target: input.targetWords,
      reached: input.words >= input.targetWords,
      progress: Math.min(1, input.words / input.targetWords),
    })
  }
  return out
}

/** 下一个目标：按档位顺序取第一个未达成；全达成返回 null */
export function nextMilestone(list: Milestone[]): Milestone | null {
  return list.find((m) => !m.reached) ?? null
}
