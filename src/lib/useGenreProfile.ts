/**
 * 当前这本书的题材档案（侧栏 / 跳转面板 / 各页读同一份）。
 *
 * 只读 projects 一行，不连带读设定表：题材是选题页写下的三个字段，
 * 这里多读一张表就会让「换题材要等半秒」变成到处都在等。
 *
 * 断档期（书还没读回来）返回 openProfile()：全部显示，宁可多给一条，
 * 也不要在打开侧栏的一瞬间先藏一半再弹回来。
 */
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { useApp } from '../store/app'
import { openProfile, profileOf, type GenreProfile } from './genreProfile'

export function useGenreProfile(): GenreProfile {
  const id = useApp((s) => s.currentProjectId)
  const row = useLiveQuery(
    async () => (id == null ? undefined : await db.projects.get(id)),
    [id],
  )
  return row ? profileOf(row) : openProfile()
}
