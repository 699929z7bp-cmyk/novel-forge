import type { Project } from '../db/types'
import { SAMPLE_MIN } from './verify'

export interface VerifyCheck {
  label: string
  ok: boolean
}

/**
 * 验证页完成度单一真源：页内 NextStepBar 与阶段条（stageStatus）都读这里，
 * 不再各写一套「什么叫做完」。
 *
 * 注意：样本量、信号数是页内现场数据，阶段条拿不到，所以阶段条只校验项目行里
 * 能存下的部分（结论、备选、理由）；样本/信号缺口由页内提示，不硬锁。
 */
export function verifyChecks(input: {
  project: Project
  signalCount: number
  sampleCount: number
  readerFilled: boolean
}): VerifyCheck[] {
  const { project: p, signalCount, sampleCount, readerFilled } = input
  const altCount = (p.alternatives ?? []).filter((x) => x && x.trim()).length
  const noteFilled = !!(p.verdictNote ?? '').trim()

  const items: VerifyCheck[] = [
    { label: '题材信号已记录', ok: signalCount > 0 },
    { label: `对标样本 ≥${SAMPLE_MIN} 本`, ok: sampleCount >= SAMPLE_MIN },
    { label: '开篇桥段已选', ok: !!p.opening },
    { label: '读者画像已填', ok: readerFilled },
    { label: '历史决定已记录', ok: !!p.verdict },
  ]

  // 备选/理由按结论分别要求，不再只盯「做」
  if (p.verdict === 'doing') items.push({ label: '差异化备选 3 条', ok: altCount >= 3 })
  else if (p.verdict === 'pivot') items.push({ label: '换角度备选 1 条', ok: altCount >= 1 })
  else if (p.verdict === 'not') items.push({ label: '当时的否决理由已写', ok: noteFilled })

  return items
}

/** 阶段条用：只看项目行可存的部分，不依赖现场查询 */
export function verifyDone(project: Project): boolean {
  if (!project.verdict) return false
  const altCount = (project.alternatives ?? []).filter((x) => x && x.trim()).length
  if (project.verdict === 'doing') return altCount >= 3
  if (project.verdict === 'pivot') return altCount >= 1
  if (project.verdict === 'not') return !!(project.verdictNote ?? '').trim()
  return true
}
