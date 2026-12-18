import type { ChapterRow } from '../db/types'

/**
 * 细纲（章节）阶段状态的唯一真源。
 *
 * 以前侧栏圆点、总览卡片、项目库主按钮、细纲页收口条各判各的：
 * 建一章就算「完成」，目标 / 冲突没写、钩子爽点断档、有红报警也放行。
 * 这里把口径收拢到一处，其它四处都从 `chapterStatus` 取数，改标准只改这一个函数。
 *
 * - `started`：已经建了章 → 侧栏圆点点亮
 * - `done`：按标准做完 → 有章 + 目标全覆盖 + 冲突全覆盖 + 钩子 / 爽点达阈值 + 无红报警
 * - `blocking`：红报警数，阻塞前进
 * - `gaps`：缺口清单，供收口条 / 总览待办 / 主按钮文案复用
 */
export interface ChapterGap {
  key: string
  label: string
}

export interface ChapterStatus {
  started: boolean
  done: boolean
  /** 红报警数：填满也挡住「正文」这一步 */
  blocking: number
  /** 卡片佐证文案 */
  val: string
  gaps: ChapterGap[]
  count: number
  goalDone: number
  conflictDone: number
  hookDone: number
  pleasureDone: number
  peopleDone: number
}

/** 钩子 / 爽点覆盖门槛：超过六成才算不断档（与收口条「过半」口径一致） */
const RATIO = 0.6

export function chapterStatus(
  chapters: ChapterRow[],
  redCount = 0,
): ChapterStatus {
  const count = chapters.length
  const goalDone = chapters.filter((c) => (c.goal ?? '').trim()).length
  const conflictDone = chapters.filter((c) => (c.conflict ?? '').trim()).length
  const hookDone = chapters.filter((c) => !!c.hookType).length
  const pleasureDone = chapters.filter((c) => !!c.pleasureType).length
  const peopleDone = chapters.filter((c) => (c.characterIds ?? []).length > 0).length

  const hookRatio = count > 0 ? hookDone / count : 0
  const pleasureRatio = count > 0 ? pleasureDone / count : 0

  const gaps: ChapterGap[] = []
  if (count === 0) {
    gaps.push({ key: 'no-chapter', label: '还没拆章' })
  } else {
    if (goalDone < count) gaps.push({ key: 'goal', label: '有章目标没写' })
    if (conflictDone < count) gaps.push({ key: 'conflict', label: '有章冲突没写' })
    if (hookRatio < RATIO) gaps.push({ key: 'hook', label: `钩子覆盖不足 ${Math.round(RATIO * 100)}%` })
    if (pleasureRatio < RATIO) gaps.push({ key: 'pleasure', label: `爽点覆盖不足 ${Math.round(RATIO * 100)}%` })
    // 人物覆盖不卡完成门禁，但缺人物的章要在缺口清单里明示
    if (peopleDone < count) gaps.push({ key: 'people', label: '有章没挂出场人物' })
    if (redCount > 0) gaps.push({ key: 'red', label: `${redCount} 处红线报警` })
  }

  const started = count > 0
  const done =
    count > 0 &&
    goalDone === count &&
    conflictDone === count &&
    hookRatio >= RATIO &&
    pleasureRatio >= RATIO &&
    redCount === 0

  const val = count === 0 ? '未拆章' : `${count} 章`

  return {
    started,
    done,
    blocking: redCount,
    val,
    gaps,
    count,
    goalDone,
    conflictDone,
    hookDone,
    pleasureDone,
    peopleDone,
  }
}
