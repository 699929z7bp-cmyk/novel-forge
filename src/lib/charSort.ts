import type { CharacterRow } from '../db/types'

/**
 * 人物档案的排序（B9，C-P1-10）。
 *
 * 以前只有一种顺序：`createdAt`（建得早的在前）。30 人的书里想「主角先」「按出场排」都得自己找。
 * 现在四种，其中「手动」尊重卡片上的 ↑ ↓ 写进 `characters.order` 的值。
 */

export type CharSort = 'manual' | 'role' | 'first' | 'name'

export const CHAR_SORTS: { key: CharSort; label: string; hint: string }[] = [
  { key: 'manual', label: '手动', hint: '按你排的顺序（用每张卡右上角的 ↑ ↓ 调）' },
  { key: 'role', label: '功能位', hint: '主角 → 主要 / 终极对手 → 助力 → 情感线 → 对照组' },
  { key: 'first', label: '首现章', hint: '正文实测优先，手填章号其次，没出现的垫底' },
  { key: 'name', label: '姓名', hint: '按中文拼音排，找人的时候比翻卡快' },
]

const ROLE_ORDER = ['主角', '主要对手', '终极对手', '助力者', '情感线', '对照组']

const roleRank = (role: string) => {
  const i = ROLE_ORDER.indexOf((role ?? '').trim())
  return i === -1 ? ROLE_ORDER.length : i
}

export interface CharSortCtx {
  /** `characterSeen()` 的产物：正文实测首现 */
  seen?: Map<number, { firstSeen: number | null }>
  /** 没填 order 的人按什么排（默认建卡时间） */
  fallback?: (r: CharacterRow) => number
}

const chapterOf = (c: CharacterRow, ctx: CharSortCtx): number => {
  const seen = c.id != null ? ctx.seen?.get(Number(c.id))?.firstSeen : null
  return seen ?? c.firstChapter ?? Number.MAX_SAFE_INTEGER
}

const orderOf = (c: CharacterRow, ctx: CharSortCtx): number => {
  const own = typeof c.order === 'number' ? c.order : null
  if (own != null) return own
  return ctx.fallback ? ctx.fallback(c) : c.createdAt
}

/**
 * 返回新数组，不改入参。
 * 「手动」以外的排序都不会写库 —— 换回手动就回到你自己排的顺序。
 */
export function sortCharacters(rows: CharacterRow[], sort: CharSort, ctx: CharSortCtx = {}): CharacterRow[] {
  const list = [...rows]
  if (sort === 'role') {
    return list.sort((a, b) => roleRank(a.role) - roleRank(b.role) || chapterOf(a, ctx) - chapterOf(b, ctx))
  }
  if (sort === 'first') {
    return list.sort((a, b) => chapterOf(a, ctx) - chapterOf(b, ctx) || orderOf(a, ctx) - orderOf(b, ctx))
  }
  if (sort === 'name') {
    return list.sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '', 'zh-Hans-CN'))
  }
  return list.sort((a, b) => orderOf(a, ctx) - orderOf(b, ctx) || a.createdAt - b.createdAt)
}

/** 手动排序时，把当前顺序整体写一遍（第一次上移/下移之前先夯实序号） */
export function manualOrder(rows: CharacterRow[], ctx: CharSortCtx = {}): { id: number; order: number }[] {
  return sortCharacters(rows, 'manual', ctx).flatMap((r, i) => (r.id == null ? [] : [{ id: Number(r.id), order: i + 1 }]))
}
