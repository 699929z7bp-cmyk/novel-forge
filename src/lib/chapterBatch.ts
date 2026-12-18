import type { ChapterRow, ChapterStatus } from '../db/types'
import { safeWordTarget } from './chapterSanitize'

/**
 * 批量改章节字段的表单口径。
 *
 * hook / pleasure / status 三个下拉：`keep` 表示「不改这一列」；
 * 钩子 / 爽点额外允许 `''`（清空）；status 只允许 draft / done。
 * wordTarget 是文本框，空串 = 不改；非空经过整数化清洗。
 */
export interface BatchForm {
  /** 钩子类型：keep / '' / HOOK_TYPES 之一 */
  hook: string
  /** 爽点类型：keep / '' / PLEASURE_TYPES 之一 */
  pleasure: string
  /** 章节状态：keep / 五态之一 */
  status: 'keep' | ChapterStatus
  /** 目标字数文本：'' 表示不改 */
  wordTarget: string
}

/** 空表单：全部「不改」 */
export const EMPTY_BATCH_FORM: BatchForm = { hook: 'keep', pleasure: 'keep', status: 'keep', wordTarget: '' }

/**
 * 由批量表单构造落库 patch。纯函数，便于单测：
 * - `keep` 的列不进 patch；
 * - 钩子 / 爽点选清空时 patch 成空串；
 * - 目标字数留空不进 patch，非空走 safeWordTarget 整数化。
 *
 * 返回 patch；`Object.keys(patch).length === 0` 即没有任何字段需要改。
 */
export function buildBatchPatch(form: BatchForm, fallbackWordTarget: number): Partial<ChapterRow> {
  const patch: Partial<ChapterRow> = {}
  if (form.hook !== 'keep') patch.hookType = form.hook
  if (form.pleasure !== 'keep') patch.pleasureType = form.pleasure
  if (form.status !== 'keep') patch.status = form.status
  const wt = form.wordTarget.trim()
  if (wt !== '') patch.wordTarget = safeWordTarget(Number(wt), fallbackWordTarget)
  return patch
}
