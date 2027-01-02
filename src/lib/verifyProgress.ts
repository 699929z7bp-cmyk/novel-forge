import type { Project } from '../db/types'
import { SAMPLE_MIN } from './verify'

export interface VerifyCheck {
  label: string
  ok: boolean
}

/**
 * 开书前核对：**只报没过的项**，全过就什么都不说。
 *
 * 消费者是方向页顶部那条提示（`data-testid="start-missing"`）。
 * 刻意不提供「x/N 完成度」这种数：选题页已经有了 9/11 与证据 4 项，
 * 再加一个只会让两处口径互相打脸。
 *
 * 注意：样本量、信号数是页内现场数据，所以这里要求调用方把数一起给进来。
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
