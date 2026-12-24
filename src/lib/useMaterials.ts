/**
 * 素材取数：内置库 6,083 条 + 本项目素材卡。
 *
 * 正文页随查栏和细纲弹窗都要「搜一条、当场插」，取数规则必须一致，
 * 所以抽到这里：两处只各写自己的插入位置，不各写一套加载逻辑。
 *
 * 内置库索引 1.1MB、正文分片 3.7MB —— 不预加载，进到「要搜素材」那一刻才拉；
 * 正文只在点插入时按分类拉一次，拉过就缓存。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { db } from '../db/db'
import type { MaterialRow } from '../db/types'
import {
  loadLibIndex,
  loadLibShard,
  searchLib,
  type LibIndex,
  type LibIndexItem,
  type LibShardItem,
} from './library'

export type MatSource = 'lib' | 'mine'
export type MatHit = { kind: 'lib'; it: LibIndexItem } | { kind: 'mine'; row: MaterialRow }

export function useMaterials(projectId: number, q: string, src: MatSource, limit = 8) {
  const [index, setIndex] = useState<LibIndex | null>(null)
  const [err, setErr] = useState('')
  const [mine, setMine] = useState<MaterialRow[] | null>(null)
  const shards = useRef(new Map<string, LibShardItem[]>())

  const loadIndex = useCallback(() => {
    if (index || err) return
    loadLibIndex()
      .then((i) => setIndex(i))
      .catch((e) => setErr(`内置库没取到：${String((e as Error)?.message ?? e).slice(0, 60)}`))
  }, [index, err])

  useEffect(() => {
    let alive = true
    db.materials
      .where('projectId')
      .equals(projectId)
      .toArray()
      .then((rows) => alive && setMine(rows))
      .catch(() => alive && setMine([]))
    return () => {
      alive = false
    }
  }, [projectId])

  const mineRows = useMemo(() => {
    const rows = mine ?? []
    const t = q.trim()
    if (!t) return rows.slice(0, limit)
    return rows.filter((r) => r.title.includes(t) || r.content.includes(t)).slice(0, limit)
  }, [mine, q, limit])

  const libHits = useMemo(() => {
    if (!index || src !== 'lib') return null
    return searchLib(index, q, { limit })
  }, [index, q, src, limit])

  const libBody = useCallback(async (it: LibIndexItem) => {
    const hit = shards.current.get(it.key)
    const rows = hit ?? (await loadLibShard(it.key))
    if (!hit) shards.current.set(it.key, rows)
    return rows.find((x) => x.id === it.id)?.content ?? ''
  }, [])

  const hits = useMemo<MatHit[]>(() => {
    if (src === 'lib') return (libHits?.hits ?? []).map((it) => ({ kind: 'lib' as const, it }))
    return (mineRows ?? []).map((row) => ({ kind: 'mine' as const, row }))
  }, [src, libHits, mineRows])

  return {
    index,
    err,
    mine,
    hits,
    libBody,
    loadIndex,
    total: index ? index.items.length.toLocaleString() : '6,083',
    libCount: libHits ? libHits.total : null,
  }
}
