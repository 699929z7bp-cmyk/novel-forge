import type { VolumeRow } from '../db/types'
import { chapterRange } from './volumes'
import type { VolumeIssue } from './volumes'

/**
 * 大纲（分卷）阶段状态的唯一真源。
 *
 * 以前侧栏圆点、总览卡片、项目库主按钮、大纲页收口条各判各的：
 * 建一卷就算「完成」，四件事没写、章范围没标也放行。这里把口径收拢到一处，
 * 其它四处都从 `outlineStatus` 取数，改标准只改这一个函数。
 *
 * - `started`：已经建了卷 → 侧栏圆点点亮
 * - `done`：按标准做完 → 有卷 + 四件事齐全 + 章范围已标 + 无红线
 * - `blocking`：红线（章范围矛盾）数，阻塞前进
 * - `gaps`：缺口清单，供总览待办 / 主按钮文案复用
 */
export interface OutlineGap {
  key: string
  label: string
}

export interface OutlineStatus {
  started: boolean
  done: boolean
  /** 红线（章范围矛盾）数 */
  blocking: number
  /** 卡片佐证文案 */
  val: string
  gaps: OutlineGap[]
  volumeCount: number
  /** 全部卷四件事写全 */
  fourDone: boolean
  /** 全部卷都标了合法章范围 */
  allRanged: boolean
}

const fourOf = (v: VolumeRow) =>
  [v.goal, v.conflict, v.climax, v.hook].filter((x) => (x ?? '').trim()).length

export function outlineStatus(
  volumes: VolumeRow[],
  issues: VolumeIssue[] = [],
): OutlineStatus {
  const volumeCount = volumes.length
  const fourDone = volumeCount > 0 && volumes.every((v) => fourOf(v) === 4)
  const allRanged = volumeCount > 0 && volumes.every((v) => chapterRange(v) != null)
  const blocking = issues.filter((i) => i.level === 'red').length

  const gaps: OutlineGap[] = []
  if (volumeCount === 0) gaps.push({ key: 'no-volume', label: '还没分卷' })
  if (volumeCount > 0 && !fourDone) gaps.push({ key: 'four-thin', label: '有卷四件事没写全' })
  if (volumeCount > 0 && !allRanged) gaps.push({ key: 'no-range', label: '有卷没标章范围' })
  if (blocking > 0) gaps.push({ key: 'red', label: `${blocking} 处章范围矛盾` })

  const started = volumeCount > 0
  const done = volumeCount > 0 && fourDone && allRanged && blocking === 0
  const val = volumeCount === 0 ? '未分卷' : `${volumeCount} 卷`

  return { started, done, blocking, val, gaps, volumeCount, fourDone, allRanged }
}
