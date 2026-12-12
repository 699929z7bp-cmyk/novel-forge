import type { ChapterRow, Project } from '../db/types'
import { countWords } from './rules'
import { STAGES } from './stages'
import { topicStatus } from './topic'
import { verifyDone } from './verifyProgress'

/**
 * 九阶段「做到哪一步」的唯一真源。
 *
 * 侧栏圆点（有没有填东西）和总览卡片（这一步是否完成）以前各写一套判断，
 * 同一本书两处状态会打架。所有阶段状态都从这里算，改口径只改这一处。
 *
 * - `started`：已经有可用内容 → 给侧栏圆点点亮
 * - `done`：这一步按标准做完 → 给总览卡片标完成
 * - `val`：卡片上的一句佐证数字 / 文案
 */
export const VERDICT_TEXT: Record<string, string> = {
  doing: '决定做',
  not: '判定不做',
  pivot: '换角度',
}

export interface StageStatusInput {
  project: Project | undefined
  chapters: ChapterRow[]
  /** 登记人物数 */
  characterCount: number
  /** 卷数 */
  volumeCount: number
  dirDone: number
  dirTotal: number
  opsDays: number
  retentionCount: number
  foreshadowCount: number
  /** 设定八栏里填了几栏（0–8） */
  settingFilled: number
}

export interface StageStatus {
  to: string
  n: string
  label: string
  started: boolean
  done: boolean
  val: string
}

const meta = (to: string) => STAGES.find((s) => s.to === to) ?? { n: '', label: '' }

export function getStageStatuses(i: StageStatusInput): StageStatus[] {
  const p = i.project
  const sorted = [...i.chapters].sort((a, b) => a.index - b.index)
  const withText = sorted.filter((c) => countWords(c.content) > 0)

  // 选题是否起步/完成，统一由 lib/topic 判：不再用「pitch && topicLine」这种两字段口径
  const topic = topicStatus(p)
  const verdict = p?.verdict || ''
  const opsStarted = i.opsDays > 0 || i.retentionCount > 0

  return [
    {
      to: '/setup',
      n: meta('/setup').n,
      label: meta('/setup').label,
      started: topic.level !== 'empty',
      done: topic.level === 'ready',
      val: [p?.genreGroup, p?.channel].filter(Boolean).join(' · ') || '未选题',
    },
    {
      to: '/verify',
      n: meta('/verify').n,
      label: meta('/verify').label,
      started: !!verdict,
      // 不只看签字：做要 3 备选、换角度要 1 备选、不要写理由，口径与页内底栏一致
      done: p ? verifyDone(p) : false,
      val: verdict ? VERDICT_TEXT[verdict] ?? '已验证' : '未下结论',
    },
    {
      to: '/direction',
      n: meta('/direction').n,
      label: meta('/direction').label,
      started: i.dirDone > 0,
      done: i.dirTotal > 0 && i.dirDone === i.dirTotal,
      val: `${i.dirDone}/${i.dirTotal}`,
    },
    {
      to: '/setting',
      n: meta('/setting').n,
      label: meta('/setting').label,
      started: i.settingFilled > 0,
      done: i.settingFilled >= 5,
      val: `${i.settingFilled}/8 类`,
    },
    {
      to: '/outline',
      n: meta('/outline').n,
      label: meta('/outline').label,
      started: i.volumeCount > 0,
      done: i.volumeCount > 0,
      val: `${i.volumeCount} 卷`,
    },
    {
      to: '/chapters',
      n: meta('/chapters').n,
      label: meta('/chapters').label,
      started: sorted.length > 0,
      done: sorted.length > 0,
      val: `${sorted.length} 章`,
    },
    {
      to: '/manuscript',
      n: meta('/manuscript').n,
      label: meta('/manuscript').label,
      started: withText.length > 0,
      done: sorted.length > 0 && withText.length === sorted.length,
      val: `${withText.length}/${sorted.length} 章`,
    },
    {
      to: '/ops',
      n: meta('/ops').n,
      label: meta('/ops').label,
      started: opsStarted,
      done: opsStarted,
      val: i.opsDays ? `${i.opsDays} 天台账` : '没记',
    },
    // 修订页没有「填没填」这回事：是否干净由一致性校验异步算，这里先给占位
    {
      to: '/revision',
      n: meta('/revision').n,
      label: meta('/revision').label,
      started: false,
      done: false,
      val: '校验中…',
    },
  ]
}
