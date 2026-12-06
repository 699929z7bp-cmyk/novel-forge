import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'
import type { ForeshadowRow, ID } from '../db/types'
import { RequireProject } from '../components/RequireProject'
import { Btn, EmptyHint, Input, PageHeader, StatCard, Textarea } from '../components/ui'
import { NextStepBar } from '../components/NextStepBar'
import { useApp } from '../store/app'

type Filter = 'open' | 'late' | 'resolved' | 'all'

const TABS: { key: Filter; label: string }[] = [
  { key: 'open', label: '未回收' },
  { key: 'late', label: '已逾期' },
  { key: 'resolved', label: '已回收' },
  { key: 'all', label: '全部' },
]

/** 一条伏笔的状态：回收了、逾期了、还等着 */
function stateOf(f: ForeshadowRow, maxIndex: number): 'resolved' | 'late' | 'open' {
  if (f.resolved) return 'resolved'
  if (f.planChapter != null && f.planChapter <= maxIndex) return 'late'
  return 'open'
}

const DOT = {
  resolved: 'bg-brand',
  late: 'bg-red-500',
  open: 'bg-amber-500',
} as const

/**
 * 一条伏笔。折叠时只有一行：状态点 + 内容 + 埋在哪 / 收在哪。
 * 点开才展开编辑 —— 伏笔簿最常见的操作是「扫一眼还剩几条没收」，
 * 每条都摊成一大张卡的话，二十条就要翻好几屏。
 */
function ForeshadowItem({
  f,
  maxIndex,
  expanded,
  onToggle,
  onDeleted,
}: {
  f: ForeshadowRow
  maxIndex: number
  expanded: boolean
  onToggle: () => void
  onDeleted: () => void
}) {
  const [draft, setDraft] = useState<ForeshadowRow>(f)
  const [confirming, setConfirming] = useState(false)
  const pending = useRef<Record<string, unknown>>({})
  const timer = useRef<number | undefined>(undefined)
  const dirty = useRef(false)

  // 库里的值变了（别处改的、刚新增的）就跟着刷新，但自己正在打字时不打断
  useEffect(() => {
    if (!dirty.current) setDraft(f)
  }, [f])

  useEffect(() => () => window.clearTimeout(timer.current), [])

  const patch = (key: string, val: unknown) => {
    setDraft((d) => ({ ...d, [key]: val }) as ForeshadowRow)
    pending.current = { ...pending.current, [key]: val }
    dirty.current = true
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(async () => {
      const changes = { ...pending.current, updatedAt: Date.now() }
      pending.current = {}
      const update = db.foreshadows.update as unknown as (
        key: number,
        changes: Record<string, unknown>,
      ) => Promise<number>
      await update(f.id!, changes)
      dirty.current = false
    }, 350)
  }

  const state = stateOf(draft, maxIndex)
  const over = state === 'late' && draft.planChapter != null ? maxIndex - draft.planChapter : 0

  return (
    <div className={`rounded-xl border bg-surface transition-[border-color,box-shadow] ${expanded ? 'border-line shadow-sm' : 'border-line/70'}`}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left transition-colors hover:bg-paper/60"
      >
        <span className={`mt-[6px] h-2 w-2 shrink-0 rounded-full ${DOT[state]}`} />
        <span className="min-w-0 flex-1">
          <span
            className={`block text-[12.5px] leading-relaxed ${
              draft.resolved ? 'text-ink-soft line-through decoration-ink-soft/30' : 'text-ink'
            } ${expanded ? '' : 'line-clamp-2'}`}
          >
            {draft.content || <span className="text-ink-soft/70">还没写这条伏笔是什么</span>}
          </span>
          {!expanded && draft.note ? (
            <span className="mt-0.5 block truncate text-[10.5px] leading-relaxed text-ink-soft/85">
              回收思路：{draft.note}
            </span>
          ) : null}
        </span>
        <span className="shrink-0 pl-2 text-right text-[10px] leading-[1.7] tabular-nums text-ink-soft/85">
          <span className="block">
            <span className={state === 'late' ? 'text-red-600' : ''}>
              {draft.planChapter != null ? `第 ${draft.planChapter} 章收` : '未定回收'}
            </span>
            {over > 0 ? <span className="ml-1 text-red-600/75">超 {over}</span> : null}
          </span>
          <span className="block">{draft.plantChapter != null ? `第 ${draft.plantChapter} 章埋` : '未标埋点'}</span>
        </span>
      </button>

      {expanded && (
        <div className="grid gap-3 border-t border-line px-3.5 py-3 sm:grid-cols-2">
          <label className="sm:col-span-2">
            <span className="mb-1 block text-[10.5px] font-medium text-ink-soft">这条伏笔是什么</span>
            <Textarea
              grow
              rows={1}
              value={draft.content}
              placeholder="陈默的第一张报修单上多了 721 户，字是他自己的"
              onChange={(e) => patch('content', e.target.value)}
            />
          </label>
          <label>
            <span className="mb-1 block text-[10.5px] font-medium text-ink-soft">埋在第几章</span>
            <Input
              type="number"
              value={draft.plantChapter == null ? '' : String(draft.plantChapter)}
              placeholder="没记就留空"
              onChange={(e) => patch('plantChapter', e.target.value === '' ? null : Number(e.target.value))}
            />
          </label>
          <label>
            <span className="mb-1 block text-[10.5px] font-medium text-ink-soft">计划在第几章回收</span>
            <Input
              type="number"
              value={draft.planChapter == null ? '' : String(draft.planChapter)}
              placeholder="填了才会算逾期"
              onChange={(e) => patch('planChapter', e.target.value === '' ? null : Number(e.target.value))}
            />
          </label>
          <label className="sm:col-span-2">
            <span className="mb-1 block text-[10.5px] font-medium text-ink-soft">
              回收思路
              <span className="ml-1.5 font-normal text-ink-soft/70">想到就记，不用等到写那一章</span>
            </span>
            <Textarea
              grow
              rows={1}
              value={draft.note ?? ''}
              placeholder="第 18 章让老周的信里带出来，陈默一直没敢拆"
              onChange={(e) => patch('note', e.target.value)}
            />
          </label>
          <div className="flex items-center justify-between gap-2 sm:col-span-2">
            <label className="flex items-center gap-2 text-[11.5px] text-ink">
              <input
                type="checkbox"
                checked={draft.resolved}
                onChange={(e) => patch('resolved', e.target.checked)}
                className="h-3.5 w-3.5 accent-[#0f6b62]"
              />
              已经回收了
            </label>
            <button
              type="button"
              onClick={async () => {
                // 不弹原生 confirm：它会冻住整个渲染进程
                if (!confirming) {
                  setConfirming(true)
                  return
                }
                await db.foreshadows.delete(f.id!)
                onDeleted()
              }}
              onBlur={() => setConfirming(false)}
              className={`inline-flex h-6 items-center rounded-md px-1.5 text-[10.5px] transition-colors ${
                confirming ? 'bg-red-50 text-red-600' : 'text-ink-soft/85 hover:bg-red-50 hover:text-red-600'
              }`}
              title="删掉这一条，不进回收站"
            >
              {confirming ? '再点一次删除' : '删除'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function ForeshadowInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  const [filter, setFilter] = useState<Filter>('open')
  const [expanded, setExpanded] = useState<ID | null>(null)

  const data = useLiveQuery(async () => {
    const [rows, chapters] = await Promise.all([
      db.foreshadows.where('projectId').equals(projectId).toArray(),
      db.chapters.where('projectId').equals(projectId).toArray(),
    ])
    return { rows, chapters }
  }, [projectId])

  if (!data) return <div className="h-40 animate-pulse rounded-xl bg-paper-deep" />

  const maxIndex = data.chapters.reduce((m, c) => Math.max(m, c.index), 0)
  const rows = data.rows
  const counts = {
    open: rows.filter((f) => !f.resolved).length,
    late: rows.filter((f) => stateOf(f, maxIndex) === 'late').length,
    resolved: rows.filter((f) => f.resolved).length,
    all: rows.length,
  }

  const rank = (f: ForeshadowRow) => {
    const s = stateOf(f, maxIndex)
    return s === 'late' ? 0 : s === 'open' ? 1 : 2
  }
  const shown = rows
    .filter((f) => (filter === 'all' ? true : filter === 'open' ? !f.resolved : stateOf(f, maxIndex) === filter))
    .sort((a, b) => {
      const r = rank(a) - rank(b)
      if (r !== 0) return r
      const pa = a.planChapter ?? 99999
      const pb = b.planChapter ?? 99999
      if (pa !== pb) return pa - pb
      return (a.plantChapter ?? 99999) - (b.plantChapter ?? 99999)
    })

  /** 按「回收章」分组：一章收四五条的时候，得在写那一章之前就看见 */
  const groups: { key: string; label: string; count: number; items: ForeshadowRow[] }[] = []
  for (const f of shown) {
    const s = stateOf(f, maxIndex)
    const key = s === 'resolved' ? 'done' : `${s}|${f.planChapter ?? 'none'}`
    const last = groups[groups.length - 1]
    if (!last || last.key !== key) {
      groups.push({
        key,
        label:
          s === 'resolved'
            ? '已回收'
            : f.planChapter == null
              ? '没定回收章'
              : s === 'late'
                ? `第 ${f.planChapter} 章该收了 · 已逾期`
                : `第 ${f.planChapter} 章收`,
        count: 0,
        items: [],
      })
    }
    const g = groups[groups.length - 1]
    g.items.push(f)
    g.count += 1
  }

  const add = async () => {
    const t = now()
    const id = await db.foreshadows.add({
      projectId,
      plantChapter: null,
      content: '',
      planChapter: null,
      resolved: false,
      note: '',
      createdAt: t,
      updatedAt: t,
    } as ForeshadowRow)
    setExpanded(id as ID)
    // 新加的一定在「全部」里，但当前若停在「已回收」会看不到它
    if (filter === 'resolved') setFilter('open')
  }

  return (
    <div className="space-y-4">
      <PageHeader
        step="✦"
        title="伏笔簿"
        desc="埋了就要标回收章，否则 60 万字时自己都会忘。这里只做一件事：让「哪些还没收」永远看得见。"
        actions={
          <Btn variant="primary" onClick={add}>
            + 埋一个伏笔
          </Btn>
        }
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard
          label="未回收"
          value={counts.open}
          unit="条"
          hint={counts.late ? `其中 ${counts.late} 条已过回收章` : '都还没到回收章'}
          tone="neutral"
        />
        <StatCard label="已逾期" value={counts.late} unit="条" hint="计划回收章 ≤ 当前章号" tone={counts.late ? 'danger' : 'neutral'} />
        <StatCard label="已回收" value={counts.resolved} unit="条" hint="勾掉后沉到列表底部" tone="neutral" />
        <StatCard label="当前进度" value={maxIndex} unit="章" hint="判断逾期的基准" tone="neutral" />
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setFilter(t.key)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] transition-[color,background-color,border-color] ${
              filter === t.key
                ? 'border-brand/35 bg-brand/10 font-medium text-brand'
                : 'border-line text-ink-soft hover:bg-surface hover:text-ink'
            }`}
          >
            {t.label}
            <span className="tabular-nums opacity-70">{counts[t.key]}</span>
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <EmptyHint>
          {counts.all === 0
            ? '还没有伏笔。第一次埋点通常是主角手里那件说不清来路的东西 —— 先记一条，回收章可以之后再定。'
            : filter === 'open'
              ? '没有待回收的伏笔，全部收干净了。'
              : filter === 'late'
                ? '没有逾期的。计划回收章过了还没收的，会落到这里。'
                : '这一栏是空的。'}
        </EmptyHint>
      ) : (
        <div className="space-y-3">
          {groups.map((g) => (
            <div key={g.key} className="space-y-2">
              <div className="flex items-center gap-2 pt-0.5">
                <span className={`text-[10.5px] font-medium ${g.key.startsWith('late') ? 'text-red-700/85' : 'text-ink-soft/80'}`}>
                  {g.label}
                </span>
                <span className="text-[10px] tabular-nums text-ink-soft/50">{g.count} 条</span>
                {g.key !== 'done' && g.count >= 3 && (
                  <span className="rounded bg-amber-100 px-1 py-0.5 text-[9.5px] text-amber-800">
                    这一章收得有点挤
                  </span>
                )}
                <span className="h-px flex-1 bg-line/60" />
              </div>
              {g.items.map((f) => (
                <ForeshadowItem
                  key={f.id}
                  f={f}
                  maxIndex={maxIndex}
                  expanded={expanded === f.id}
                  onToggle={() => setExpanded(expanded === f.id ? null : f.id!)}
                  onDeleted={() => setExpanded(null)}
                />
              ))}
            </div>
          ))}
        </div>
      )}

      <NextStepBar step="✦ 伏笔" to="/manuscript" nextLabel="⑦ 正文" />
    </div>
  )
}

export function ForeshadowPage() {
  return (
    <RequireProject>
      <ForeshadowInner />
    </RequireProject>
  )
}