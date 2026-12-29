import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'
import { newGid } from '../db/gid'
import type { ID } from '../db/types'
import { Badge, Btn, Input, Skeleton } from './ui'
import { Dialog } from './Dialog'
import { noteError } from '../lib/errorLog'
import { toast } from '../lib/toast'
import {
  catName,
  isCollected,
  loadLibIndex,
  loadLibShard,
  materialFromLib,
  searchLib,
  type LibIndex,
  type LibIndexItem,
  type LibShardItem,
} from '../lib/library'

/**
 * 内置库：把「墨稿桌面版」那套 6,083 条写作模板搬进来用。
 *
 * 三条硬规矩：
 * 1) 索引只在第一次切到这个 tab 时取一次，取不到就明确说「没取到」，不装作空库；
 * 2) 正文按分类分片懒加载，点开某条才取，不在列表里把 104 万字一次读进来；
 * 3) 收进素材库 = 真写进 materials 表（带 lib:id 标签），不是只做个「已收藏」按钮糊人。
 */
export function BuiltinLibrary({ projectId, readOnly }: { projectId: ID; readOnly: boolean }) {
  const [index, setIndex] = useState<LibIndex | null>(null)
  const [loadErr, setLoadErr] = useState('')
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('all')
  const [open, setOpen] = useState<LibIndexItem | null>(null)
  const [shard, setShard] = useState<LibShardItem | null>(null)
  const [shardErr, setShardErr] = useState('')
  const [busy, setBusy] = useState(false)
  /** S-33：36 个分类全铺是 6 行、约 300 px，先给 12 个 */
  const [catsOpen, setCatsOpen] = useState(false)
  /** 一次铺 60 张卡就是 5,700 px 的墙：先给 24 张，不够再点 */
  const [shownN, setShownN] = useState(24)
  const shardCache = useRef(new Map<string, LibShardItem>())

  useEffect(() => {
    let alive = true
    loadLibIndex()
      .then((ix) => {
        if (alive) setIndex(ix)
      })
      .catch((err: unknown) => {
        noteError(err, 'library-index')
        if (alive) setLoadErr(err instanceof Error ? err.message : '内置库索引没取到')
      })
    return () => {
      alive = false
    }
  }, [])

  const mine = useLiveQuery(() => db.materials.where('projectId').equals(projectId).toArray(), [projectId])
  const maxOrder = useMemo(() => {
    const rows = mine ?? []
    return rows.length ? Math.max(...rows.map((r) => r.order)) : 0
  }, [mine])

  const result = useMemo(() => (index ? searchLib(index, q, { cat, limit: 60 }) : null), [index, q, cat])
  const totalChars = useMemo(
    () => (index ? index.items.reduce((n, it) => n + it.len, 0) : 0),
    [index],
  )

  const openDetail = async (it: LibIndexItem) => {
    setOpen(it)
    setShard(null)
    setShardErr('')
    const hit = shardCache.current.get(it.id)
    if (hit) {
      setShard(hit)
      return
    }
    try {
      const list = await loadLibShard(it.key)
      for (const x of list) shardCache.current.set(x.id, x)
      setShard(shardCache.current.get(it.id) ?? null)
      if (!shardCache.current.get(it.id)) setShardErr('这条在分片里没找到正文')
    } catch (err) {
      noteError(err, 'library-shard')
      setShardErr(err instanceof Error ? err.message : '正文没取到')
    }
  }

  const collect = async (it: LibIndexItem, body: LibShardItem | null) => {
    if (readOnly) return
    setBusy(true)
    try {
      await db.materials.add(
        { ...materialFromLib(it, body ?? undefined, {
          projectId,
          order: maxOrder + 1,
          catLabel: index ? catName(index, it.key) : '内置素材',
          now: now(),
        }), gid: newGid() },
      )
      toast(`「${it.title}」已收进素材库`, 'ok')
    } catch (err) {
      noteError(err, 'library-collect')
      toast('没收进本机；再试一次', 'error')
    } finally {
      setBusy(false)
    }
  }

  if (loadErr) {
    return (
      <div className="rounded-xl border border-warn/40 bg-warn/[0.06] px-4 py-6 text-small text-ink-soft">
        <p className="font-medium text-ink">内置库没加载出来</p>
        <p className="mt-1">{loadErr}。素材文件在 <code>public/library/</code>，先在仓库里跑一次 <code>node scripts/build-library.mjs</code>。</p>
        <Btn size="sm" className="mt-3" onClick={() => window.location.reload()}>重试</Btn>
      </div>
    )
  }

  if (!index) {
    return (
      <div className="space-y-2">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-28 w-full" />
        <p className="text-small text-ink-soft/85">正在取内置库索引（6,000+ 条，只取标题与标签，正文按需取）…</p>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Input
          value={q}
          onChange={(e) => { setQ(e.target.value); setShownN(24) }}
          placeholder="搜标题 / 标签 / 用法，例如「开篇 退婚」「五感 描写」"
          aria-label="搜索内置素材"
        />
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-ink-soft">
          <span data-testid="lib-count">
            {q.trim() || cat !== 'all'
              ? `${(result?.total ?? 0).toLocaleString()} 条命中 · 全库 ${index.items.length.toLocaleString()} 条 / ${(totalChars / 10000).toFixed(0)} 万字`
              : `全库 ${index.items.length.toLocaleString()} 条 / ${(totalChars / 10000).toFixed(0)} 万字 · 先给 ${Math.min(24, index.items.length).toLocaleString()} 条，点「再看 24 条」往下翻`}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          aria-pressed={cat === 'all'}
          onClick={() => { setCat('all'); setShownN(24) }}
          className={`rounded-full border px-2.5 py-1 text-small transition-colors ${
            cat === 'all' ? 'border-brand/45 bg-brand/8 font-medium text-brand' : 'border-line text-ink-soft hover:text-ink'
          }`}
        >
          全库 {index.items.length.toLocaleString()}
        </button>
        {(catsOpen ? index.cats : index.cats.slice(0, 12)).map((c) => (
          <button
            key={c.key}
            type="button"
            aria-pressed={cat === c.key}
            onClick={() => { setCat(cat === c.key ? 'all' : c.key); setShownN(24) }}
            className={`rounded-full border px-2.5 py-1 text-small transition-colors ${
              cat === c.key ? 'border-brand/45 bg-brand/8 font-medium text-brand' : 'border-line text-ink-soft hover:text-ink'
            }`}
          >
            {c.name} {c.n.toLocaleString()}
          </button>
        ))}
        {index.cats.length > 12 && (
          <button
            type="button"
            aria-expanded={catsOpen}
            onClick={() => setCatsOpen((v) => !v)}
            className="rounded-full border border-dashed border-line px-2.5 py-1 text-small text-ink-soft transition-colors hover:border-brand/45 hover:text-brand"
          >
            {catsOpen ? '收起分类' : `展开全部 ${index.cats.length} 类`}
          </button>
        )}
      </div>

      {result && result.hits.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line px-4 py-10 text-center text-small text-ink-soft">
          没搜到。换个更短的词试试（「退婚」比「开篇退婚逆袭」好搜）。
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3">
          {(result?.hits ?? []).slice(0, shownN).map((it) => {
            const got = isCollected(mine ?? [], it.id)
            return (
              <article key={it.id} className="flex flex-col rounded-xl border border-line bg-surface p-4">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone="muted">{catName(index, it.key)}</Badge>
                  {it.framework && <Badge tone="brand">{it.framework}</Badge>}
                  {got && <Badge tone="brand">已收录</Badge>}
                  <h3 className="min-w-0 flex-1 truncate font-medium text-ink" title={it.title}>{it.title}</h3>
                </div>
                <p className="mt-1.5 line-clamp-2 text-small text-ink-soft">{it.desc || '（没有一句话说明）'}</p>
                <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-2">
                  {(it.tags ?? []).slice(0, 4).map((t) => <Badge key={t} tone="muted">#{t}</Badge>)}
                  <span className="text-small text-ink-soft/85">{it.len} 字</span>
                  <Btn size="xs" className="ml-auto" onClick={() => void openDetail(it)}>看全文</Btn>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {result && result.hits.length > shownN && (
        <button
          type="button"
          onClick={() => setShownN((n) => n + 24)}
          className="w-full rounded-xl border border-dashed border-line px-3 py-2 text-small text-ink-soft transition-colors hover:border-brand/45 hover:text-brand"
        >
          再看 24 条 · 还有 {(result.hits.length - shownN).toLocaleString()} 条（用分类或更准的词收窄更快）
        </button>
      )}

      {open && (
        <Dialog label={`内置素材 ${open.title}`} onClose={() => setOpen(null)} panelClassName="w-[min(860px,94vw)] max-h-[86vh] overflow-hidden rounded-2xl border border-line bg-paper shadow-xl">
          <div className="flex items-start gap-2 border-b border-line px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone="muted">{catName(index, open.key)}</Badge>
                {open.framework && <Badge tone="brand">{open.framework}</Badge>}
                <h2 className="min-w-0 truncate font-semibold text-ink">{open.title}</h2>
              </div>
              <p className="mt-1 text-small text-ink-soft">{open.desc}</p>
            </div>
            <Btn size="xs" variant="ghost" onClick={() => setOpen(null)}>关闭</Btn>
          </div>
          <div className="max-h-[62vh] overflow-auto px-4 py-3" data-testid="lib-detail">
            {shardErr ? (
              <p className="text-small text-warn">{shardErr}</p>
            ) : !shard ? (
              <div className="space-y-2">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-5/6" />
              </div>
            ) : (
              <pre className="whitespace-pre-wrap break-words font-sans text-body leading-relaxed text-ink">{shard.content}</pre>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
            <span className="text-small text-ink-soft">{shard ? `${shard.content.length} 字` : '正文加载中…'}</span>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <Btn
                size="sm"
                disabled={!shard}
                onClick={async () => {
                  if (!shard) return
                  try {
                    await navigator.clipboard.writeText(shard.content)
                    toast('正文已复制', 'ok')
                  } catch {
                    toast('复制被浏览器挡住；手动选一段吧', 'error')
                  }
                }}
              >
                复制全文
              </Btn>
              <Btn
                size="sm"
                variant="primary"
                disabled={readOnly || busy || !shard || isCollected(mine ?? [], open.id)}
                onClick={() => void collect(open, shard)}
              >
                {isCollected(mine ?? [], open.id) ? '已收进素材库' : '收进素材库'}
              </Btn>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  )
}
