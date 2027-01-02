import type { Project } from '../db/types'
import { CHANNELS } from './options'
import { VOLUME_WORDS } from './volumes'

/**
 * 「选题做没做完」的唯一口径。
 *
 * 以前四处各说各话：
 * - 选题页体检：7 项（不看目标字数）
 * - projectStage：有 pitch 或 topicLine 就跳过①
 * - stageStatus：pitch && topicLine 就算完成
 * - 项目库徽章：只看 genreGroup
 * 同一本书在四个地方四个状态，用户没法信。所有判断都从这里取。
 */
export const PITCH_MIN = 20
export const PITCH_GOOD = 40
export const PITCH_MAX = 200

export type TopicLevel = 'empty' | 'partial' | 'ready'

export interface TopicCheck {
  key: string
  label: string
  ok: boolean
  /** 还没填（中性），区别于填了但不合格（红） */
  empty: boolean
  /**
   * 这一项用的是兜底值，不是作者选过的（B6）。
   * 只做标注，不翻 ok：2000 字/章本身是合理节奏，把「没改默认值」判成不合格，
   * 会把一批刻意用 2000 的作者永远卡在①门外。
   */
  defaulted?: boolean
}

export interface TopicStatus {
  level: TopicLevel
  passed: number
  total: number
  checks: TopicCheck[]
}

const EMPTY: TopicStatus = { level: 'empty', passed: 0, total: 0, checks: [] }

export function topicStatus(p: Partial<Project> | null | undefined): TopicStatus {
  if (!p) return EMPTY

  const subs = p.subGenres ?? []
  const tags = p.tags ?? []
  const pitch = (p.pitch ?? '').trim()
  const pitchLen = pitch.length
  const targetWords = p.targetWords ?? 0
  const chapterWords = p.chapterWords ?? 0
  const dailyWords = p.dailyWords ?? 0
  const channelDef = CHANNELS.find((c) => c.value === p.channel)
  /** 单章还是兜底值（新建项目没填时被补成 2000），不是作者改过的数 */
  const chapterIsDefault = chapterWords === VOLUME_WORDS.fallbackChapterWords

  const checks: TopicCheck[] = [
    { key: 'genre', label: '题材池已选（只选 1 个）', ok: !!p.genreGroup, empty: !p.genreGroup },
    {
      key: 'sub',
      label: `具体题材 1–2 个（当前 ${subs.length}）`,
      ok: subs.length >= 1 && subs.length <= 2,
      empty: subs.length === 0,
    },
    {
      key: 'tags',
      label: `标签 3–5 个（当前 ${tags.length}）`,
      ok: tags.length >= 3 && tags.length <= 5,
      empty: tags.length === 0,
    },
    { key: 'channel', label: '频道已选', ok: !!p.channel, empty: !p.channel },
    {
      key: 'pitch',
      label: `卖点 ≥ ${PITCH_MIN} 字（当前 ${pitchLen}）`,
      ok: pitchLen >= PITCH_MIN,
      empty: pitchLen === 0,
    },
    {
      key: 'target',
      label: `目标总字数 ≥ 1 万字（当前 ${targetWords ? `${Math.round(targetWords / 10000)} 万` : '未填'}）`,
      ok: targetWords >= 10000,
      empty: !targetWords,
    },
    {
      key: 'length',
      // 新建项目没填单章时会被补成 2000（volumes 的兜底值）：说出来，别让它冒充「人选过」
      label: chapterIsDefault
        ? `单章 ${chapterWords} 字（默认值，未改）· 日更 ${dailyWords > 0 ? dailyWords + ' 字' : '未填'}`
        : '单章字数 / 日更已填',
      ok: targetWords > 0 && chapterWords > 0 && dailyWords > 0,
      empty: targetWords <= 0 || (chapterWords <= 0 && dailyWords <= 0),
      defaulted: chapterIsDefault,
    },
    ...(channelDef?.chapterWordsMax
      ? [
          {
            key: 'channelMax',
            label: `单章 ≤ ${channelDef.chapterWordsMax} 字（${channelDef.value}口径，当前 ${chapterWords}）`,
            ok: chapterWords > 0 && chapterWords <= channelDef.chapterWordsMax,
            empty: chapterWords <= 0,
          },
        ]
      : []),
  ]

  const passed = checks.filter((c) => c.ok).length
  // 只有内容字段算「动过」：新书默认的 2000/6000 只用于节奏测算，不代表人选过题
  const touched = !!(
    p.genreGroup ||
    subs.length ||
    tags.length ||
    p.channel ||
    p.platform ||
    pitch ||
    p.topicLine?.trim()
  )
  const level: TopicLevel = passed === checks.length ? 'ready' : touched ? 'partial' : 'empty'

  return { level, passed, total: checks.length, checks }
}