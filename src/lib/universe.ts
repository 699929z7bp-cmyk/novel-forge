import type { ID, Project, UniverseRow } from '../db/types'

/**
 * 系列 / 宇宙：纯函数部分。
 *
 * 挂载关系只有一处真源 —— `Project.universeId`。宇宙表本身不存成员列表，
 * 这样删宇宙不会留下悬空的 id 列表，改名也不用回写每本书。
 */
export interface UniverseBook {
  project: Project
  words: number
}

/** 一本共享设定值得写多长：少于这个字数，基本等于没写 */
export const UNIVERSE_NOTE_MIN = 30

/** 某个宇宙下的书：按最近写作时间排，和项目库口径一致（lastWrite 由调用方传入） */
export function booksOf(projects: Project[], universeId: ID, wordsOf: (p: Project) => number = () => 0): UniverseBook[] {
  return projects
    .filter((p) => p.universeId === universeId)
    .map((p) => ({ project: p, words: wordsOf(p) }))
}

/** 宇宙一句话概括：几本书、多少字、设定写完没 */
export function universeLine(row: UniverseRow, books: UniverseBook[]): string {
  const words = books.reduce((n, b) => n + b.words, 0)
  const parts = [`${books.length} 本`]
  if (words > 0) parts.push(`${(words / 10000).toFixed(1).replace(/\.0$/, '')} 万字`)
  if (!row.note.trim()) parts.push('设定待写')
  return parts.join(' · ')
}

/**
 * 按宇宙（书架）给书分组，供书库「按书架」视图用。
 * 没挂宇宙的书归「未分组」，不强迫作者建系列；空书架不显示。
 * 返回 [{ key, label, rows }]，key 加前缀避免和「状态分组」的 key 撞。
 */
export function groupByUniverse(
  projects: Project[],
  universes: UniverseRow[],
): Array<{ key: string; label: string; rows: Project[] }> {
  const byName = new Map<string, Project[]>()
  for (const u of [...universes]
    .filter((u) => !!u.name?.trim())
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))) {
    byName.set(u.name, [])
  }
  for (const p of projects) {
    const u = universes.find((x) => x.id === p.universeId)
    const name = u ? u.name : '未分组'
    const arr = byName.get(name) ?? []
    arr.push(p)
    byName.set(name, arr)
  }
  return [...byName.entries()]
    .filter(([, rows]) => rows.length > 0)
    .map(([label, rows]) => ({ key: `u:${label}`, label, rows }))
}

/** 跨书共享设定的体检：只有一本书挂进来，说明「系列」还没成立 */
export function universeHint(books: UniverseBook[], note: string): string {
  if (!books.length) return '还没有书挂进来：先在下面「挂一本书」里选一本'
  if (books.length === 1) return '只有一本：系列至少要两本才需要共享设定'
  if (note.trim().length < UNIVERSE_NOTE_MIN) return `共享设定才 ${note.trim().length} 字，建议写清世界观、时间线口径、不能改的规则`
  return `共享设定 ${note.trim().length} 字，够用`
}