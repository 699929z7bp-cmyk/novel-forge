import type { Project } from '../db/types'

/**
 * 选题页会写的字段。updatedAt / gid 这些同步元数据不参与「谁改了什么」的比较，
 * 否则每次自动保存都会被当成一次内容改动。
 */
export const SETUP_FIELDS: (keyof Project)[] = [
  'title',
  'genreGroup',
  'subGenres',
  'tags',
  'topicLine',
  'pitch',
  'pitchChecks',
  'channel',
  'targetWords',
  'chapterWords',
  'dailyWords',
  'stockWords',
  'startDate',
]

/** 语义上必须一起看的字段：大类一换，子类就得重选，不能当成两个独立字段各存各的 */
const COUPLED_FIELDS: (keyof Project)[][] = [['genreGroup', 'subGenres']]

/** 数组、字符串、数字都按值比；这里的数据都很小，JSON 比深比较省事且够用 */
export const sameProjectValue = (a: unknown, b: unknown) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** 对方这一版到底改了哪些字段（只算选题页关心的那些） */
export function changedProjectFields(prev: Project, next: Project): (keyof Project)[] {
  return SETUP_FIELDS.filter((k) => !sameProjectValue(prev[k], next[k]))
}

/**
 * 哪些改动会真的撞车。
 * 只改不同字段时返回空数组 —— 调用方可以安静地并进来，不用打扰作者。
 * 大类/子类算一组：只改其中一个也算撞车，否则会拼出「玄幻 + 都市异能」这种非法组合。
 */
export function conflictedProjectFields(
  changed: (keyof Project)[],
  localKeys: (keyof Project)[],
): (keyof Project)[] {
  const out = new Set(changed.filter((k) => localKeys.includes(k)))
  for (const group of COUPLED_FIELDS) {
    if (group.some((k) => changed.includes(k)) && group.some((k) => localKeys.includes(k))) {
      for (const k of group) if (changed.includes(k) || localKeys.includes(k)) out.add(k)
    }
  }
  return [...out]
}