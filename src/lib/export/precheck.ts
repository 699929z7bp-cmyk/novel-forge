import type { ChapterRow, ForeshadowRow, VolumeRow } from '../../db/types'
import { countWords } from '../../lib/rules'
import { isDone } from '../../lib/chapterStatusValue'
import {
  normalizeVolumes,
  overlappingPairs,
  danglingRanges,
  duplicateIndexes,
} from '../../lib/volumes'

export type PrecheckLevel = 'warn' | 'error'

export type PrecheckCode =
  | 'no-content'
  | 'empty-chapter'
  | 'gap-index'
  | 'volume-out-of-range'
  | 'volume-overlap'
  | 'volume-duplicate-index'
  | 'draft-heavy'
  | 'unresolved-foreshadow'

export interface PrecheckIssue {
  level: PrecheckLevel
  code: PrecheckCode
  message: string
  /** 能一键跳过去的章号：空章、未回收伏笔的埋设章 */
  chapter?: number
}

/**
 * 导出前体检：只报「交稿前值得看一眼」的问题，不做语义判断。
 * 纯函数、不碰 DOM，可命令行单测。判定为误报可以忽略，不拦导出。
 *
 * 与修订页的四类一致性校验分工：那边查「写歪了没有」，这边查「交出去的东西整不整齐」。
 */
export function precheckExport(
  chapters: ChapterRow[],
  volumes: VolumeRow[] = [],
  foreshadows: ForeshadowRow[] = [],
): PrecheckIssue[] {
  const issues: PrecheckIssue[] = []
  const sorted = [...chapters].sort((a, b) => a.index - b.index)
  const withText = sorted.filter((c) => countWords(c.content) > 0)

  if (withText.length === 0) {
    issues.push({
      level: 'error',
      code: 'no-content',
      message: '全书还没有正文，导出文件会是空的，先去 ⑦ 正文写一章。',
    })
    return issues
  }

  // 空章：细纲占了行、正文还没写。导出本来就跳过，这里只提醒一句
  const empties = sorted.filter((c) => countWords(c.content) === 0)
  if (empties.length) {
    const shown = empties
      .slice(0, 5)
      .map((c) => `第 ${c.index} 章${c.title ? `《${c.title}》` : ''}`)
      .join('、')
    const more = empties.length > 5 ? ` 等 ${empties.length} 章` : ''
    issues.push({
      level: 'warn',
      code: 'empty-chapter',
      message: `${empties.length} 章还没写正文：${shown}${more}（导出时会自动跳过）`,
      chapter: empties[0]?.index,
    })
  }

  // 章号缺号：导出保持原编号，不会自动补齐，提前说一声
  const indexes = sorted.map((c) => c.index)
  const max = indexes[indexes.length - 1] ?? 0
  const present = new Set(indexes)
  const missing: number[] = []
  for (let i = 1; i <= max; i++) if (!present.has(i)) missing.push(i)
  if (missing.length) {
    const shown = missing.slice(0, 5).join('、')
    const more = missing.length > 5 ? ` 等 ${missing.length} 个号` : ''
    issues.push({
      level: 'warn',
      code: 'gap-index',
      message: `章号不连续，缺第 ${shown}${more}；导出章号保持原样，不会自动补齐。`,
    })
  }

  // 卷区间：非法 / 反向、超出已有章、两卷重叠、卷号重复 —— 判定口径与大纲体检共用同一套纯函数
  const norm = normalizeVolumes(volumes)
  for (const n of norm) {
    const v = n.volume
    const label = v.title || `第 ${v.index} 卷`
    if (n.reason === 'bad' || n.reason === 'reverse') {
      issues.push({
        level: 'warn',
        code: 'volume-out-of-range',
        message: `卷「${label}」区间 ${v.fromChapter}–${v.toChapter} 不合法（应为从 1 起、起始不晚于结束的整数章号）。`,
      })
    }
  }
  for (const n of danglingRanges(norm, max)) {
    issues.push({
      level: 'warn',
      code: 'volume-out-of-range',
      message: `卷「${n.volume.title || `第 ${n.volume.index} 卷`}」区间 ${n.range!.from}–${n.range!.to} 超出当前章节范围（1–${max}）。`,
    })
  }
  for (const [a, b] of overlappingPairs(norm)) {
    issues.push({
      level: 'warn',
      code: 'volume-overlap',
      message: `卷「${a.volume.title || `第 ${a.volume.index} 卷`}」与「${b.volume.title || `第 ${b.volume.index} 卷`}」区间重叠，按卷打包时章节会重复。`,
    })
  }
  for (const group of duplicateIndexes(volumes)) {
    const idx = group[0].index
    issues.push({
      level: 'warn',
      code: 'volume-duplicate-index',
      message: `第 ${idx} 卷号被 ${group.length} 卷共用，按卷打包时会混在一起，先把卷号改开。`,
    })
  }

  // 伏笔未回收：只在导出前提醒，不替作者判断「有意留白」还是「忘了收」
  const pending = foreshadows.filter((f) => !f.resolved)
  if (pending.length) {
    const shown = pending
      .slice(0, 5)
      .map((f) => {
        const at = f.plantChapter ? `第 ${f.plantChapter} 章` : '未标章'
        const what = f.content ? `「${f.content.slice(0, 12)}」` : ''
        return `${at}${what}`
      })
      .join('、')
    const more = pending.length > 5 ? ` 等 ${pending.length} 条` : ''
    issues.push({
      level: 'warn',
      code: 'unresolved-foreshadow',
      message: `${pending.length} 条伏笔还没回收：${shown}${more}。导出前建议标成已回收，或确认是有意留白。`,
      chapter: pending[0]?.plantChapter ?? undefined,
    })
  }

  // 草稿占比：有正文的章里八成以上还没定稿
  const drafts = withText.filter((c) => !isDone(c.status))
  if (withText.length >= 3 && drafts.length / withText.length >= 0.8) {
    issues.push({
      level: 'warn',
      code: 'draft-heavy',
      message: `有正文的 ${withText.length} 章里 ${drafts.length} 章仍是草稿，投稿前建议先定稿。`,
    })
  }

  return issues
}