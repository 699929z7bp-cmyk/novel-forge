import { useEffect, useMemo, useState } from 'react'
import { Dialog } from './Dialog'
import { Btn } from './ui'
import type { ID } from '../db/types'
import { toast } from '../lib/toast'
import { LIB_LABEL, LIB_TABLES, copyEntries, libraryOf, seriesBooks, type LibEntry, type LibTable } from '../lib/universeLibrary'

/**
 * 「从系列里带入」（U-5）。
 *
 * 只做一件事：把同系列另一本书里的名词 / 势力 / 金手指 / 世界观复制过来。
 * 不搞实时同步 —— 复制完各改各的，文案里写清楚这一点，免得作者以为改了会两本一起变。
 */
export function UniverseImportDialog({
  projectId,
  onClose,
  onDone,
}: {
  projectId: ID
  onClose: () => void
  onDone: () => void
}) {
  const [books, setBooks] = useState<{ id: ID; title: string }[] | null>(null)
  const [from, setFrom] = useState<ID | null>(null)
  const [entries, setEntries] = useState<LibEntry[]>([])
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    seriesBooks(projectId)
      .then((list) => {
        if (!alive) return
        const rows = list.map((b) => ({ id: b.project.id!, title: b.project.title || '未命名' }))
        setBooks(rows)
        if (rows[0]) setFrom(rows[0].id)
      })
      .catch(() => alive && setBooks([]))
    return () => {
      alive = false
    }
  }, [projectId])

  useEffect(() => {
    if (from == null) return
    let alive = true
    libraryOf(projectId, from)
      .then((rows) => {
        if (!alive) return
        setEntries(rows)
        setPicked(new Set())
      })
      .catch(() => alive && setEntries([]))
    return () => {
      alive = false
    }
  }, [projectId, from])

  const groups = useMemo(
    () =>
      LIB_TABLES.map((t) => ({ table: t as LibTable, rows: entries.filter((e) => e.table === t) })).filter(
        (g) => g.rows.length > 0,
      ),
    [entries],
  )
  const pickable = entries.filter((e) => !e.exists)

  const toggle = (key: string) => {
    setPicked((cur) => {
      const next = new Set(cur)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const run = async () => {
    const picks = entries
      .filter((e) => picked.has(`${e.table}:${e.id}`))
      .map((e) => ({ table: e.table, id: e.id }))
    if (!picks.length) return
    setBusy(true)
    try {
      const res = await copyEntries(projectId, picks)
      onDone()
      onClose()
      if (res.added) {
        toast(`已带入 ${res.added} 条${res.skipped ? `，跳过 ${res.skipped} 条（同名/读不到）` : ''}`, 'ok', {
          label: '撤销',
          run: () => {
            void res.undo().then((n) => toast(n ? `已撤回 ${n} 条` : '没东西可撤'))
          },
        })
      } else {
        toast('一条都没带进来（都同名或读不到）')
      }
    } catch {
      toast('带入失败，库里没留半截数据', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog onClose={onClose} label="从系列里带入设定">
      <div
        data-testid="nf-lib-panel"
        className="max-h-[calc(100vh-2rem)] w-[min(94vw,560px)] overflow-y-auto rounded-2xl border border-line bg-surface p-5 shadow-[var(--shadow-card)]"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-base font-semibold text-ink">从系列里带入</div>
            <p className="mt-1 text-small leading-relaxed text-ink-soft">
              复制一份到这本书，<span className="text-ink">改这边不会改那边</span>。同名条目自动跳过。
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="关闭带入面板"
            className="min-h-7 shrink-0 rounded-lg border border-line px-2 py-1 text-small text-ink-soft hover:bg-paper-deep"
          >
            ✕
          </button>
        </div>

        {books === null ? (
          <p className="mt-4 text-small text-ink-soft">正在看系列里有哪几本…</p>
        ) : books.length === 0 ? (
          <p className="mt-4 text-small leading-relaxed text-ink-soft">
            这本书还没挂到系列（或者系列里只有它自己）。去
            <a href="#/universe" className="mx-1 text-brand underline decoration-line underline-offset-2">
              系列 / 宇宙
            </a>
            把两本书挂进同一个宇宙，就能互相带设定。
          </p>
        ) : (
          <>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="text-small text-ink-soft">从</span>
              <select
                value={from ?? ''}
                onChange={(e) => setFrom(Number(e.target.value))}
                data-testid="nf-lib-source"
                aria-label="选一本来源书"
                className="h-8 rounded-lg border border-line bg-surface px-2 text-small text-ink"
              >
                {books.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title}
                  </option>
                ))}
              </select>
              <span className="text-small text-ink-soft">带入</span>
            </div>

            {entries.length === 0 ? (
              <p className="mt-3 text-small text-ink-soft">这本书还没有可带入的设定（名词 / 势力 / 金手指 / 世界观都空着）。</p>
            ) : (
              <div className="mt-3 space-y-3">
                {groups.map((g) => (
                  <div key={g.table}>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-small font-medium text-ink">{LIB_LABEL[g.table]}</span>
                      <button
                        type="button"
                        onClick={() => {
                          const keys = g.rows.filter((r) => !r.exists).map((r) => `${r.table}:${r.id}`)
                          const all = keys.every((k) => picked.has(k))
                          setPicked((cur) => {
                            const next = new Set(cur)
                            for (const k of keys) {
                              if (all) next.delete(k)
                              else next.add(k)
                            }
                            return next
                          })
                        }}
                        className="min-h-7 text-small text-ink-soft underline decoration-line underline-offset-2 hover:text-ink"
                      >
                        全选
                      </button>
                    </div>
                    <div className="mt-1 space-y-0.5">
                      {g.rows.map((r) => {
                        const key = `${r.table}:${r.id}`
                        return (
                          <label
                            key={key}
                            className={`flex items-start gap-2 rounded-md px-1 py-0.5 text-small ${
                              r.exists ? 'text-ink-soft/60' : 'text-ink hover:bg-paper-deep/60'
                            }`}
                          >
                            <input
                              type="checkbox"
                              disabled={r.exists}
                              checked={picked.has(key)}
                              onChange={() => toggle(key)}
                              data-testid="nf-lib-item"
                              data-lib-table={r.table}
                              className="mt-0.5"
                            />
                            <span className="min-w-0 flex-1">
                              <span className="font-medium">{r.name}</span>
                              {r.exists && <span className="ml-1.5 text-ink-soft/85">已有</span>}
                              {!!r.sub && <span className="ml-1.5 text-ink-soft">{r.sub}</span>}
                            </span>
                          </label>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        <div className="mt-5 flex items-center justify-between gap-2">
          <span className="text-small text-ink-soft">
            {picked.size ? `选 ${picked.size} 条` : pickable.length ? `可带入 ${pickable.length} 条` : '没有可带入的'}
          </span>
          <div className="flex gap-2">
            <Btn variant="ghost" onClick={onClose}>
              取消
            </Btn>
            <Btn
              variant="primary"
              disabled={!picked.size || busy || readOnlyBusy(books)}
              onClick={() => void run()}
              data-testid="nf-lib-run"
            >
              {busy ? '带入中…' : '带入'}
            </Btn>
          </div>
        </div>
      </div>
    </Dialog>
  )
}

/** 来源书列表还没落地时按钮不该可点（避免点了个空） */
const readOnlyBusy = (books: { id: ID }[] | null) => !books || books.length === 0
