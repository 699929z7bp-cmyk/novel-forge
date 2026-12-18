import type { ChapterRow, VolumeRow } from '../db/types'
import { groupByVolume, volumeLabel } from './volumes'

/** 分组查看模式：按卷 / 按支线 / 按视角 */
export type GroupMode = 'volume' | 'sideLine' | 'viewpoint'

export interface ChapterGroup {
  /** 按卷分组时带上所属卷；支线 / 视角分组没有卷 */
  volume?: VolumeRow
  /** 组标题：卷名，或支线 / 视角名，未标注组给兜底文案 */
  label: string
  chapters: ChapterRow[]
}

const blankLabel: Record<Exclude<GroupMode, 'volume'>, string> = {
  sideLine: '未标注支线',
  viewpoint: '未标注视角',
}

/** 取章节的分组字段值；空白一律归未标注组 */
function fieldValue(c: ChapterRow, mode: Exclude<GroupMode, 'volume'>): string {
  const v = mode === 'sideLine' ? c.sideLine : c.viewpoint
  return (v ?? '').trim()
}

/** 按单个文本字段聚合；组顺序按组内最靠前的章号，未标注组排在最后 */
function groupByField(chapters: ChapterRow[], mode: Exclude<GroupMode, 'volume'>): ChapterGroup[] {
  const sorted = [...chapters].sort((a, b) => a.index - b.index)
  const byValue = new Map<string, ChapterRow[]>()
  const blank: ChapterRow[] = []
  for (const c of sorted) {
    const v = fieldValue(c, mode)
    if (v) {
      const arr = byValue.get(v) ?? []
      arr.push(c)
      byValue.set(v, arr)
    } else {
      blank.push(c)
    }
  }
  const groups: ChapterGroup[] = [...byValue.entries()].map(([label, chapters]) => ({
    label,
    chapters,
  }))
  // 组内最前章号排序，保证组顺序稳定、可预期
  groups.sort((a, b) => a.chapters[0].index - b.chapters[0].index)
  if (blank.length) groups.push({ label: blankLabel[mode], chapters: blank })
  return groups
}

/**
 * 按选定模式分组章节。
 * - volume：沿用卷区间分组（区间外 / 未分卷进末组）；
 * - sideLine / viewpoint：按对应字段聚合，空白进未标注组。
 */
export function groupChapters(
  chapters: ChapterRow[],
  volumes: VolumeRow[],
  mode: GroupMode,
): ChapterGroup[] {
  if (mode === 'sideLine') return groupByField(chapters, 'sideLine')
  if (mode === 'viewpoint') return groupByField(chapters, 'viewpoint')
  return groupByVolume(chapters, volumes).map((g) => ({
    volume: g.volume,
    label: g.volume ? volumeLabel(g.volume) : '未分卷',
    chapters: g.chapters,
  }))
}

/** 收集本书某字段的去重取值（供筛选下拉）；去掉空白与重复 */
export function fieldOptions(
  chapters: ChapterRow[],
  mode: Exclude<GroupMode, 'volume'>,
): string[] {
  const set = new Set<string>()
  for (const c of chapters) {
    const v = fieldValue(c, mode)
    if (v) set.add(v)
  }
  return [...set].sort((a, b) => a.localeCompare(b, 'zh-CN'))
}

/**
 * 分组模式本机记忆（设备偏好，不随项目同步）。
 * 键 nf:chapter-group；读到非法值回「按卷」。
 */
const GROUP_MODE_KEY = 'nf:chapter-group'

export function readGroupMode(): GroupMode {
  try {
    const v = localStorage.getItem(GROUP_MODE_KEY)
    return v === 'sideLine' || v === 'viewpoint' ? v : 'volume'
  } catch {
    return 'volume'
  }
}

export function saveGroupMode(m: GroupMode): void {
  try {
    localStorage.setItem(GROUP_MODE_KEY, m)
  } catch {
    /* 隐私模式存不住：下次回到按卷 */
  }
}
