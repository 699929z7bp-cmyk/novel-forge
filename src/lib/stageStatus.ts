import type { ChapterRow, Project, VolumeRow } from '../db/types'
import { countWords } from './rules'
import { STAGES } from './stages'
import { topicStatus } from './topic'
import { outlineStatus } from './outlineStatus'
import { chapterStatus } from './chapterStatus'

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
  /** 卷明细：大纲阶段口径统一走 outlineStatus 纯函数 */
  volumes: VolumeRow[]
  dirDone: number
  dirTotal: number
  /** 红线数：填满也拦住「方向」这一步，和方向页的完成定义保持一致 */
  dirBlocking?: number
  opsDays: number
  retentionCount: number
  foreshadowCount: number
  /** 设定八栏里填了几栏（0–8） */
  settingFilled: number
  /** 细纲红报警数：填满也拦住「正文」这一步，和细纲页收口条同一个完成定义 */
  chapterBlocking?: number
  /** 大纲红线数：填满也拦住「细纲」这一步，和大纲页收口条同一个完成定义 */
  volumeBlocking?: number
  /**
   * 市场准入（四条证据：扫榜 / 对标 / 卖点 / 避雷）：这里只收结论，算式在 lib/topicBoard.topicGate。
   * 不传 = 这一层不参与判定（侧栏圆点等调用不为难）；总览显式传，于是
   * 「体检 8/8、四环 40 分」不会再被标成完成。
   */
  topicGate?: { ok: boolean; done: number; total: number }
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
  const opsStarted = i.opsDays > 0 || i.retentionCount > 0
  // 大纲完成口径与大纲页收口条、项目库主按钮同一个纯函数
  const outline = outlineStatus(i.volumes)
  // 细纲完成口径与细纲页收口条同一个纯函数
  const chapter = chapterStatus(sorted, i.chapterBlocking ?? 0)

  /**
   * ① 的 val：没到「全过」时只说一个数——表单 + 证据的总数（7 + 4 = 11）。
   * 以前写「7/7 · 证据 2/4」，读的人要先做一次加法才知道到底还差几项；
   * 两层各自的原数留在选题页，这里跟选题页环、收口条是同一个数。
   */
  const topicVal = (() => {
    const gate = i.topicGate
    if (gate && !gate.ok) return `${topic.passed + gate.done}/${topic.total + gate.total}`
    return [p?.subGenres?.[0] || p?.genreGroup, p?.channel].filter(Boolean).join(' · ') || '未选题'
  })()

  return [
    {
      to: '/setup',
      n: meta('/setup').n,
      label: meta('/setup').label,
      started: topic.level !== 'empty',
      // 两道门都要过：表单体检全过 + 市场准入（四条证据）。缺哪道都在 val 里说出来
      done: topic.level === 'ready' && (i.topicGate?.ok ?? true),
      val: topicVal,
    },
    {
      to: '/direction',
      n: meta('/direction').n,
      label: meta('/direction').label,
      started: i.dirDone > 0,
      // 与 getDirectionStatus 同一个定义：填满且没有红线才算完成
      done: i.dirTotal > 0 && i.dirDone === i.dirTotal && (i.dirBlocking ?? 0) === 0,
      val: `${i.dirDone}/${i.dirTotal}${(i.dirBlocking ?? 0) > 0 ? ` · ${i.dirBlocking} 处红线` : ''}`,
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
      started: outline.started,
      // 页面收口条会拦红线；侧栏 / 总览必须同口径，否则「总览说完成、页面说有矛盾」
      done: outline.done && (i.volumeBlocking ?? 0) === 0,
      val: outline.val,
    },
    {
      to: '/chapters',
      n: meta('/chapters').n,
      label: meta('/chapters').label,
      // 细纲完成口径与细纲页收口条、项目库主按钮同一个纯函数
      started: chapter.started,
      done: chapter.done && (i.chapterBlocking ?? 0) === 0,
      val: chapter.val,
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
