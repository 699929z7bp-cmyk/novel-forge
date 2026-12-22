import type { RelationRow } from '../db/types'

/**
 * 关系区的三种看法（B7，C-P1-1/C-P1-11）：
 *   all       全部
 *   issue     只看硬伤（自连 / 悬空 / 重复 —— 与体检条那枚数字同一份 relationLint）
 *   nochapter 只看没记建立章（图上只标类型，等于这条边没有时间位置）
 *
 * 这三条 + 类型下拉 + 图上点人（focusId）会叠在一起生效，所以过滤只写一份。
 */
export type RelFilter = 'all' | 'issue' | 'nochapter'

export interface RelFilterInput {
  /** 图上点中的那个人：只留他参与的边 */
  focusId?: number | null
  filter?: RelFilter
  /** 类型筛选：空串 = 全部类型 */
  type?: string
  /** 体检算出的硬伤关系 id（同一行可能命中多条，交给 Set 去重） */
  issueIds?: number[]
}

export const REL_FILTERS: { key: RelFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'issue', label: '只看硬伤' },
  { key: 'nochapter', label: '未标章' },
]

/** focusId 与类型先叠一遍：chip 上的数字要跟「点了以后能剩几条」对得上 */
function scoped(list: RelationRow[], focusId: number | null | undefined, type: string): RelationRow[] {
  return list.filter(
    (r) => (focusId == null || r.fromId === focusId || r.toId === focusId) && (!type || r.type === type),
  )
}

export function filterRelations(list: RelationRow[], input: RelFilterInput = {}): RelationRow[] {
  const { focusId = null, filter = 'all', type = '', issueIds = [] } = input
  const issues = new Set(issueIds.map(Number))
  return scoped(list, focusId, type).filter((r) => {
    if (filter === 'issue') return issues.has(Number(r.id))
    if (filter === 'nochapter') return r.sinceChapter == null
    return true
  })
}

/** 三个 chip 上的数字：作用域内总数 / 硬伤几条 / 未标章几条 */
export function filterCounts(
  list: RelationRow[],
  input: Omit<RelFilterInput, 'filter'> = {},
): { all: number; issue: number; nochapter: number } {
  const { focusId = null, type = '', issueIds = [] } = input
  const issues = new Set(issueIds.map(Number))
  const base = scoped(list, focusId, type)
  return {
    all: base.length,
    issue: base.filter((r) => issues.has(Number(r.id))).length,
    nochapter: base.filter((r) => r.sinceChapter == null).length,
  }
}

/** 筛到 0 条时的说法：得让人知道是「真没有」还是「被筛掉了」 */
export function emptyFilterText(input: RelFilterInput = {}): string {
  const { filter = 'all', type = '', focusId = null } = input
  if (filter === 'issue') return '当前筛选下没有硬伤关系 —— 切回「全部」能看剩下的。'
  if (filter === 'nochapter') return '每条关系都记了建立章 —— 切回「全部」能看剩下的。'
  if (type) return `没有「${type}」这类关系 —— 切回「全部」能看剩下的。`
  return focusId == null ? '' : '这个人还没有关系。'
}
