import { useEffect, useMemo, useRef, useState } from 'react'
import { db } from '../db/db'
import type { MaterialRow } from '../db/types'
import { Btn, Select } from './ui'
import { toast } from '../lib/toast'
import {
  LIB_TAG,
  catName,
  loadLibIndex,
  loadLibShard,
  searchLib,
  type LibIndex,
  type LibIndexItem,
  type LibShardItem,
  type LibSearchResult,
} from '../lib/library'
import { kindLabel, materialParas, previewOf } from '../lib/insertMaterial'

/**
 * 随查栏里的「素材」卡：写到一半卡住，能就地搜到一条能用的，插进光标。
 *
 * 为什么放在正文页而不只放素材页：
 * 素材页是「找灵感」，正文页是「正在写、当场要一句景物或一句台词」。
 * 后者每多一次切页、复制、粘贴，作者就多一分不写了。
 *
 * 取数分两栏：
 * - 内置库（6,083 条）：索引懒加载、点插入时才拉分片，别让正文页为一格素材多下 4.8MB；
 * - 本项目素材卡：开卡读一次，量小。
 *
 * 插入前会认一次「这条是提示词骨架还是能直接用的片段」——
 * 库里相当一部分是给 AI 的骨架（`【小说类型】{填写小说类型}`），插进正文没有意义，
 * 但删掉或改写整库又不该由我们决定，所以只在插入后提醒一句。
 */
export function MaterialAside({
  projectId,
  chapterIndex,
  onInsert,
}: {
  projectId: number
  chapterIndex: number
  /** 把段落块插到光标。由正文页实现，卡片只给文本 */
  onInsert: (block: string, where: 'caret' | 'end') => void
}) {
  const [q, setQ] = useState('')
  const [src, setSrc] = useState<'lib' | 'mine'>('lib')
  const [index, setIndex] = useState<LibIndex | null>(null)
  const [err, setErr] = useState('')
  const [mine, setMine] = useState<MaterialRow[] | null>(null)
  const [busy, setBusy] = useState('')
  const shards = useRef(new Map<string, LibShardItem[]>())

  const loadIndex = () => {
    if (index || err) return
    loadLibIndex()
      .then((i) => setIndex(i))
      .catch((e) => setErr(`内置库没取到：${String((e as Error)?.message ?? e).slice(0, 60)}`))
  }

  /* 卡片收起就不挂载，所以「挂载」本身就等于「作者要看素材」—— 这时候拉索引最合适 */
  useEffect(() => {
    void loadIndex()
    // 只在挂载时拉一次；index / err 已存在时 loadIndex 自己会跳过
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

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
    if (!t) return rows.slice(0, 8)
    return rows.filter((r) => r.title.includes(t) || r.content.includes(t)).slice(0, 8)
  }, [mine, q])

  const libHits: LibSearchResult | null = useMemo(() => {
    if (!index || src !== 'lib') return null
    return searchLib(index, q, { limit: 8 })
  }, [index, q, src])

  const shardOf = async (key: string) => {
    const c = shards.current.get(key)
    if (c) return c
    const rows = await loadLibShard(key)
    shards.current.set(key, rows)
    return rows
  }

  const nChars = (s: string) => s.replace(/\n/g, '').length

  /** 内置库条目：正文在分片里，按分类 key 拉一次后缓存 */
  const insertLib = async (it: LibIndexItem) => {
    setBusy(it.id)
    let body = ''
    try {
      const rows = await shardOf(it.key)
      body = rows.find((x) => x.id === it.id)?.content ?? ''
    } catch (e) {
      setBusy('')
      toast(`插入失败：${String((e as Error)?.message ?? e).slice(0, 50)}`, 'error')
      return
    }
    setBusy('')
    const block = materialParas(body).join('\n')
    if (!block) {
      toast('这条素材的正文是空的，可能只设了框架', 'error')
      return
    }
    onInsert(block, 'caret')
    if (kindLabel(body) === '提示词') {
      toast(`已插入 ${nChars(block)} 字 · 提示词骨架，正文要改写成叙事`)
    } else {
      toast(`已插入「${it.title}」${nChars(block)} 字，撤销可退回`)
    }
  }

  const insertMine = (r: MaterialRow) => {
    const block = materialParas(r.content).join('\n')
    if (!block) {
      toast('这条素材没有正文', 'error')
      return
    }
    onInsert(block, 'caret')
    if (kindLabel(r.content) === '提示词') {
      toast(`已插入 ${nChars(block)} 字 · 提示词骨架，正文要改写成叙事`)
    } else {
      toast(`已插入「${r.title}」${nChars(block)} 字，撤销可退回`)
    }
  }

  const total = index ? index.items.length.toLocaleString() : '6,083'
  const libCount = libHits ? libHits.total : null

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <Select
          compact
          aria-label="素材来源"
          value={src}
          onChange={(e) => {
            const v = e.target.value === 'mine' ? 'mine' : 'lib'
            setSrc(v)
            if (v === 'lib') loadIndex()
          }}
        >
          <option value="lib">内置库 {total} 条</option>
          <option value="mine">本项目 {mine ? mine.length : 0} 条</option>
        </Select>
        <span className="text-micro text-ink-soft/85">插到第 {chapterIndex} 章光标处</span>
      </div>

      <input
        aria-label="搜素材"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => loadIndex()}
        placeholder={src === 'lib' ? '退婚 / 开篇 / 打脸…' : '标题或正文里的词'}
        className="w-full rounded-md border border-line bg-surface px-2 py-1 text-small outline-none placeholder:text-ink-soft/50 focus:border-brand/50"
      />

      {src === 'lib' && !index && !err && (
        <div className="rounded-md border border-dashed border-line px-2 py-2 text-center">
          <span className="text-micro text-ink-soft">正在取索引…</span>
        </div>
      )}
      {err && <p className="text-micro leading-relaxed text-warn-ink-soft">{err}</p>}

      {src === 'lib' && index && (
        <>
          <p className="text-micro tabular-nums text-ink-soft/85" data-testid="mat-lib-count">
            {libCount == null ? `全库 ${total} 条` : `${libCount} 条命中 · 全库 ${total} 条 · 104 万字`}
          </p>
          {(libHits?.hits ?? []).map((it) => (
            <div key={it.id} className="rounded-md border border-line/70 bg-surface px-2 py-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 truncate text-small font-medium text-ink" title={it.title}>
                  {it.title}
                </span>
                <Btn
                  className="shrink-0 px-1.5 py-0.5 text-micro"
                  disabled={busy === it.id}
                  title="把这条素材的正文插到这一章的光标处"
                  data-testid="mat-insert"
                  onClick={() => void insertLib(it)}
                >
                  {busy === it.id ? '插入中' : '插入'}
                </Btn>
              </div>
              <div className="mt-0.5 text-micro text-ink-soft/70">
                {catName(index, it.key)} · {it.len} 字{it.framework ? ` · ${it.framework}` : ''}
              </div>
              {it.desc && (
                <div className="mt-0.5 line-clamp-2 text-micro leading-[1.6] text-ink-soft/85">{it.desc}</div>
              )}
            </div>
          ))}
          {libHits && libHits.total === 0 && (
            <p className="rounded-md border border-dashed border-line px-2 py-2 text-center text-micro text-ink-soft">
              没搜到。换个更短的词试试，两个字最容易命中。
            </p>
          )}
        </>
      )}

      {src === 'mine' && (
        <>
          {(mineRows ?? []).map((r) => (
            <div key={r.id} className="rounded-md border border-line/70 bg-surface px-2 py-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 truncate text-small font-medium text-ink" title={r.title}>
                  {r.title}
                </span>
                <Btn className="shrink-0 px-1.5 py-0.5 text-micro" onClick={() => insertMine(r)}>
                  插入
                </Btn>
              </div>
              <div className="mt-0.5 text-micro text-ink-soft/70">
                {r.kind}
                {(r.tags ?? []).includes(LIB_TAG) ? ' · 来自内置库' : ''}
                {' · '}
                {kindLabel(r.content)}
              </div>
              <div className="mt-0.5 line-clamp-2 text-micro leading-[1.6] text-ink-soft/85">
                {previewOf(r.content, 60)}
              </div>
            </div>
          ))}
          {mine && mine.length === 0 && (
            <p className="rounded-md border border-dashed border-line px-2 py-2 text-center text-micro leading-relaxed text-ink-soft">
              还没收过素材。去 <span className="text-brand">素材库</span> 收两条，这里就能直接插。
            </p>
          )}
        </>
      )}
    </div>
  )
}
