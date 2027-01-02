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
 *
 * 分母固定 7：频道不给这一组加项。轻小说 / 少儿有单章上限，但那是
 * 「length 这一项合不合格」的一部分，不是第 8 项——否则切一下频道，
 * 环上的分母就从 11 变成 12，人会以为自己的进度被扣了。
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
  /** 频道的单章上限（只有轻小说 3000 / 少儿 2500 有硬口径）：并入 length 项，不再单独占一项 */
  const chapterMax = channelDef?.chapterWordsMax ?? 0
  const overChapterMax = chapterMax > 0 && chapterWords > chapterMax

  const checks: TopicCheck[] = [
    {
      key: 'genre',
      // 空态不该读成一句指令（「题材池已选」+「只选 1 个」凑在一起像在下命令），分开说
      label: p.genreGroup ? '题材池已选（只选 1 个）' : '题材池还没选',
      ok: !!p.genreGroup,
      empty: !p.genreGroup,
    },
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
      // 「（当前 未填）」中间那个空格是数字与占位字粘出来的，读起来像错字：分两句写
      label: targetWords
        ? `目标总字数 ≥ 1 万字（当前 ${Math.round(targetWords / 10000)} 万）`
        : '目标总字数还没填',
      ok: targetWords >= 10000,
      empty: !targetWords,
    },
    {
      key: 'length',
      /**
       * 单章上限（轻小说 3000 / 少儿 2500）不再单独算一项：
       * 一项「单章 ≤ 3000 字」会让这两个频道的分母变成 8、总数变成 12，
       * 于是同一本书切一下频道，Hero 的环就从 11 跳到 12——用户看到的是「我什么都没改，进度掉了一项」。
       * 上限本身是真实约束，所以并入这一项：超了就判不过，并把上限写在文案里。
       */
      label: overChapterMax
        ? `单章 ${chapterWords} 字超过本频道上限 ${chapterMax} 字`
        : chapterIsDefault
          ? `单章 ${chapterWords} 字（默认值，未改）· 日更 ${dailyWords > 0 ? dailyWords + ' 字' : '未填'}`
          : chapterMax
            ? `单章字数 / 日更已填（本频道 ≤ ${chapterMax} 字）`
            : '单章字数 / 日更已填',
      ok: targetWords > 0 && chapterWords > 0 && dailyWords > 0 && !overChapterMax,
      empty: targetWords <= 0 || (chapterWords <= 0 && dailyWords <= 0),
      defaulted: chapterIsDefault,
    },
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