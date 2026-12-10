import type { ChapterRow, VolumeRow } from '../../db/types'
import { countWords } from '../../lib/rules'

export type PrecheckLevel = 'warn' | 'error'

export type PrecheckCode =
  | 'no-content'
  | 'empty-chapter'
  | 'gap-index'
  | 'volume-out-of-range'
  | 'volume-overlap'
  | 'draft-heavy'

export interface PrecheckIssue {
  level: PrecheckLevel
  code: PrecheckCode
  message: string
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

  // 卷区间：越界、两卷重叠
  const ranged = volumes.filter((v) => v.fromChapter != null && v.toChapter != null)
  for (const v of ranged) {
    const from = v.fromChapter ?? 0
    const to = v.toChapter ?? 0
    if (from < 1 || to > max || from > to) {
      issues.push({
        level: 'warn',
        code: 'volume-out-of-range',
        message: `卷「${v.title || `第 ${v.index} 卷`}」区间 ${from}–${to} 超出当前章节范围（1–${max}）。`,
      })
    }
  }
  for (let i = 0; i < ranged.length; i++) {
    for (let j = i + 1; j < ranged.length; j++) {
      const a = ranged[i]
      const b = ranged[j]
      const aFrom = a.fromChapter ?? 0
      const aTo = a.toChapter ?? 0
      const bFrom = b.fromChapter ?? 0
      const bTo = b.toChapter ?? 0
      if (aFrom <= bTo && bFrom <= aTo) {
        issues.push({
          level: 'warn',
          code: 'volume-overlap',
          message: `卷「${a.title || `第 ${a.index} 卷`}」与「${b.title || `第 ${b.index} 卷`}」区间重叠，按卷打包时章节会重复。`,
        })
      }
    }
  }

  // 草稿占比：有正文的章里八成以上还没定稿
  const drafts = withText.filter((c) => c.status !== 'done')
  if (withText.length >= 3 && drafts.length / withText.length >= 0.8) {
    issues.push({
      level: 'warn',
      code: 'draft-heavy',
      message: `有正文的 ${withText.length} 章里 ${drafts.length} 章仍是草稿，投稿前建议先定稿。`,
    })
  }

  return issues
}