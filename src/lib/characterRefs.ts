import type { ID } from '../db/types'

/**
 * 人物被删之后，别的地方还挂着他的 id。
 *
 * 删除走的是回收站（可以恢复 7 天），但章节 / 卷里的 `characterIds` 与关系表里的 fromId/toId
 * 从来没人清理：于是「本卷 5 个人」里有一个已经不存在了，选择器只显示 4 个，
 * 关系图上是 ghost。这一份把「谁还挂着」「要改哪几行」算清楚，写库交给调用方。
 */

export interface IdRow {
  id?: ID
  characterIds?: ID[]
  title?: string
  index?: number
}

export interface CharacterRefHit {
  chapters: IdRow[]
  volumes: IdRow[]
  chapterCount: number
  volumeCount: number
}

/** 这个人物被哪些章节 / 卷挂靠 */
export function characterRefs(id: ID, chapters: IdRow[], volumes: IdRow[]): CharacterRefHit {
  const cs = chapters.filter((c) => Array.isArray(c.characterIds) && c.characterIds.includes(id))
  const vs = volumes.filter((v) => Array.isArray(v.characterIds) && v.characterIds.includes(id))
  return { chapters: cs, volumes: vs, chapterCount: cs.length, volumeCount: vs.length }
}

/** 摘掉一个 id（其余 id 与顺序原样保留） */
export function withoutId(ids: ID[], id: ID): ID[] {
  return ids.filter((x) => x !== id)
}

/** 删除前摆后果：让人在第二次点下去之前就知道会牵动多少处 */
export function deleteNoteOf(hit: CharacterRefHit, relationCount: number): string {
  const parts: string[] = []
  if (hit.chapterCount) parts.push(`${hit.chapterCount} 章的出场名单`)
  if (hit.volumeCount) parts.push(`${hit.volumeCount} 卷的本卷人物`)
  if (relationCount) parts.push(`${relationCount} 条关系线`)
  if (!parts.length) return '他没有被任何章节、卷或关系引用，删掉只影响这一条档案。'
  return `还会从 ${parts.join('、')} 里摘掉他。回收站能恢复档案，但摘掉的挂靠要重新选。`
}

/** 计数口径：只数还活着的人（被删的 id 不算「本卷有 3 个人」） */
export function hasLive(ids: ID[] | undefined, alive: Set<ID>): boolean {
  return (ids ?? []).some((id) => alive.has(id))
}

export function splitIds(ids: ID[] | undefined, alive: Set<ID>): { alive: ID[]; dangling: ID[] } {
  const a: ID[] = []
  const d: ID[] = []
  for (const id of ids ?? []) (alive.has(id) ? a : d).push(id)
  return { alive: a, dangling: d }
}

/** 全书失效挂靠总数（章节 + 卷）：删过人却没清理过的旧书会命中这里 */
export function danglingTotal(chapters: IdRow[], volumes: IdRow[], alive: Set<ID>): number {
  let n = 0
  for (const r of [...chapters, ...volumes]) {
    for (const id of r.characterIds ?? []) if (!alive.has(id)) n += 1
  }
  return n
}

/** 清掉这些行里指向已删人物的 id；返回真正需要写回的行（没有变化的不返回） */
export function purgePlan(chapters: IdRow[], volumes: IdRow[], alive: Set<ID>): IdRow[] {
  const out: IdRow[] = []
  for (const r of [...chapters, ...volumes]) {
    if (!Array.isArray(r.characterIds) || r.characterIds.length === 0) continue
    const next = r.characterIds.filter((id) => alive.has(id))
    if (next.length !== r.characterIds.length) out.push({ ...r, characterIds: next })
  }
  return out
}
