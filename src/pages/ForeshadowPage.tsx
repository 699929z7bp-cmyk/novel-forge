import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'
import type { ForeshadowRow, ID } from '../db/types'
import { RequireProject } from '../components/RequireProject'
import { Btn, EmptyHint, Input, PageHeader, Section, StatCard, Textarea } from '../components/ui'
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
  nextFree,
  expanded,
  onToggle,
  onDeleted,
}: {
  f: ForeshadowRow
  maxIndex: number
  /** 下一章的章号：没定回收章时，一键排到这里 */
  nextFree: number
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
      // 必须挂在 table 实例上调用：把 update 摘出来单跑，Dexie 里的 this.core 会丢，写入直接抛错
      await db.foreshadows.update(f.id!, changes as Partial<ForeshadowRow>)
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
        <span className="shrink-0 pl-1.5 text-right text-[10px] leading-[1.6] tabular-nums text-ink-soft/85">
          <span className={`block ${state === 'late' ? 'text-red-600' : ''}`}>
            {draft.planChapter != null ? `第${draft.planChapter}章收` : '未定回收'}
            {over > 0 ? <span className="ml-1 text-red-600/75">超{over}</span> : null}
          </span>
          <span className={`block ${draft.plantChapter != null ? 'text-ink-soft/60' : 'text-ink-soft/45'}`}>
            {draft.plantChapter != null ? `第${draft.plantChapter}章埋` : '未标埋点'}
          </span>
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
            <span className="mb-1 flex items-baseline justify-between gap-2 text-[10.5px] font-medium text-ink-soft">
              <span>计划在第几章回收</span>
              {draft.planChapter == null && (
                <button
                  type="button"
                  onClick={() => patch('planChapter', nextFree)}
                  className="rounded px-1 py-0.5 text-[10px] font-normal text-brand/85 transition-colors hover:bg-brand/10 hover:text-brand"
                  title={`排到第 ${nextFree} 章，马上开始算逾期`}
                >
                  排到第 {nextFree} 章
                </button>
              )}
            </span>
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

/**
 * 埋收时间轴：横轴是章号，上一排埋点、下一排回收。
 * 一眼看出来的不是总数，而是「哪一段埋了一堆、哪一章要收四五条」。
 */
function ForeshadowTimeline({ rows, maxIndex }: { rows: ForeshadowRow[]; maxIndex: number }) {
  const lastPlan = rows.reduce((m, f) => Math.max(m, f.planChapter ?? 0), 0)
  const lastPlant = rows.reduce((m, f) => Math.max(m, f.plantChapter ?? 0), 0)
  const end = Math.max(maxIndex, lastPlan, lastPlant, 1)
  const span = Math.min(end, 40)
  const from = Math.max(1, end - span + 1)
  const cols = Array.from({ length: span }, (_, i) => from + i)

  const plant = new Map<number, number>()
  const plan = new Map<number, number>()
  rows.forEach((f) => {
    if (f.plantChapter != null) plant.set(f.plantChapter, (plant.get(f.plantChapter) ?? 0) + 1)
    if (f.planChapter != null && !f.resolved) plan.set(f.planChapter, (plan.get(f.planChapter) ?? 0) + 1)
  })
  const maxBar = Math.max(1, ...plant.values(), ...plan.values())
  const h = (n: number) => (n > 0 ? Math.max(4, Math.round((n / maxBar) * 26)) : 0)
  // 章数不多时把条数写在柱子上，多了就只留柱形（悬停有 title）
  const showNum = span <= 24

  return (
    <div className="space-y-1.5">
      <div className="overflow-x-auto">
        <div className="flex min-w-full items-stretch gap-[2px]" style={{ minWidth: `${span * 12 + 18}px` }}>
          {cols.map((ch) => {
            const p = plant.get(ch) ?? 0
            const r = plan.get(ch) ?? 0
            const overdue = r > 0 && ch <= maxIndex
            return (
              <div
                key={ch}
                className="relative flex min-w-0 flex-1 flex-col items-center"
                title={`第 ${ch} 章 · 埋 ${p} 条 · 收 ${r} 条${overdue ? '（已过章）' : ''}`}
              >
                <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-line/35" aria-hidden />
                <div className="relative flex h-[40px] w-full flex-col items-center justify-end">
                  {showNum && p > 0 && (
                    <span className="mb-0.5 text-[9px] leading-none tabular-nums text-brand/80">{p}</span>
                  )}
                  <div className="w-[5px] rounded-t-sm bg-brand/45" style={{ height: `${h(p)}px` }} />
                </div>
                <div className="relative h-[2px] w-full bg-line/70" />
                <div className="relative flex h-[40px] w-full flex-col items-center justify-start">
                  <div
                    className={`w-[5px] rounded-b-sm ${overdue ? 'bg-red-400/90' : 'bg-amber-400/80'}`}
                    style={{ height: `${h(r)}px` }}
                  />
                  {showNum && r > 0 && (
                    <span
                      className={`mt-0.5 text-[9px] leading-none tabular-nums ${
                        overdue ? 'text-red-500/85' : 'text-amber-600/85'
                      }`}
                    >
                      {r}
                    </span>
                  )}
                </div>
                <span
                  className={`relative mt-0.5 text-[9px] tabular-nums ${
                    ch % 5 === 0 || ch === end ? 'text-ink-soft/75' : 'text-transparent'
                  }`}
                >
                  {ch}
                </span>
              </div>
            )
          })}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-ink-soft/85">
        <span className="inline-flex items-center gap-1">
          <i className="h-2 w-2 rounded-sm bg-brand/40" />
          埋点
        </span>
        <span className="inline-flex items-center gap-1">
          <i className="h-2 w-2 rounded-sm bg-amber-400/75" />
          还没到章
        </span>
        <span className="inline-flex items-center gap-1">
          <i className="h-2 w-2 rounded-sm bg-red-400/85" />
          过了章没收
        </span>
        {end > span && <span className="text-ink-soft/60">只显示最近 {span} 章</span>}
      </div>
    </div>
  )
}

function ForeshadowInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  const [filter, setFilter] = useState<Filter>('open')
  const [expanded, setExpanded] = useState<ID | null>(null)
  const [q, setQ] = useState('')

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
  const kw = q.trim()
  const shown = rows
    .filter((f) => (filter === 'all' ? true : filter === 'open' ? !f.resolved : stateOf(f, maxIndex) === filter))
    .filter((f) => !kw || `${f.content} ${f.note ?? ''}`.toLowerCase().includes(kw.toLowerCase()))
    .sort((a, b) => {
      const r = rank(a) - rank(b)
      if (r !== 0) return r
      const pa = a.planChapter ?? 99999
      const pb = b.planChapter ?? 99999
      if (pa !== pb) return pa - pb
      return (a.plantChapter ?? 99999) - (b.plantChapter ?? 99999)
    })

  const nextFree = maxIndex + 1
  const missingPlan = rows.filter((f) => !f.resolved && f.planChapter == null)
  const planAhead = rows.filter((f) => !f.resolved && f.planChapter != null).map((f) => f.planChapter!)
  const nearest = planAhead.length ? Math.min(...planAhead) : null
  const crowded = rows.filter((f) => !f.resolved && f.planChapter != null)
  const crowdedByChapter = new Set<number>()
  crowded.forEach((f) => {
    if (crowded.filter((x) => x.planChapter === f.planChapter).length >= 3) crowdedByChapter.add(f.planChapter!)
  })

  /**
   * 分组：逾期合成一组（每条自己标着第几章该收，不必一章一个组头，翻起来更短），
   * 没定回收章单独一组，其余按章分，已回收沉底。
   */
  const groups: { key: string; label: string; hint?: string; count: number; items: ForeshadowRow[] }[] = []
  for (const f of shown) {
    const s = stateOf(f, maxIndex)
    const key =
      s === 'resolved' ? 'done' : s === 'late' ? 'late' : f.planChapter == null ? 'none' : `open|${f.planChapter}`
    const last = groups[groups.length - 1]
    if (!last || last.key !== key) {
      groups.push({
        key,
        label:
          s === 'resolved'
            ? '已回收'
            : s === 'late'
              ? '已逾期 · 该收没收'
              : f.planChapter == null
                ? '没定回收章'
                : `第 ${f.planChapter} 章收`,
        hint:
          s === 'late'
            ? `最早的第 ${f.planChapter} 章就该收了`
            : f.planChapter == null
              ? '不排章就不会算逾期，也不会被提醒'
              : undefined,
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

      <Section
        title="埋收节奏"
        desc="上一排埋点，下一排回收。看着空的那几章，就是读者手里什么都没有的那几章；红柱子挨在一起的，是要在同一章里收一堆。"
      >
        {counts.all === 0 ? (
          <EmptyHint>还没有伏笔。先记一条，给埋点章号填上「第 1 章」，这条时间轴就长出来了。</EmptyHint>
        ) : (
          <ForeshadowTimeline rows={rows} maxIndex={maxIndex} />
        )}
        <p className="mt-2.5 text-[10.5px] leading-relaxed text-ink-soft">
          {counts.late > 0
            ? `逾期 ${counts.late} 条：从第 ${nextFree} 章起每章收 1 条，${counts.late} 章之内能收完。`
            : counts.open > 0
              ? `还有 ${counts.open} 条没收${nearest != null ? `，最近一条排在第 ${nearest} 章` : ''}${
                  missingPlan.length > 0 ? `；其中 ${missingPlan.length} 条还没定回收章` : ''
                }。`
              : '没有待收的伏笔，这一版埋的坑都填了。'}
          {crowdedByChapter.size > 0 && (
            <span className="text-amber-800/90">
              {' '}
              第 {[...crowdedByChapter].sort((a, b) => a - b).join('、')} 章各要收 3 条以上，一章塞不下就往前挪。
            </span>
          )}
        </p>
      </Section>

      <div className="flex flex-wrap items-center justify-between gap-2">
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
        {rows.length > 8 && (
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`搜内容 / 回收思路（共 ${rows.length} 条）`}
            className="w-full max-w-[240px] py-1 text-[11px]"
          />
        )}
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
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5">
                <span className={`text-[10.5px] font-medium ${g.key === 'late' ? 'text-red-700/85' : 'text-ink-soft/80'}`}>
                  {g.label}
                </span>
                <span className="text-[10px] tabular-nums text-ink-soft/50">{g.count} 条</span>
                {g.key.startsWith('open|') && g.count >= 3 && (
                  <span className="rounded bg-amber-100 px-1 py-0.5 text-[9.5px] text-amber-800">
                    这一章收得有点挤
                  </span>
                )}
                {g.hint && <span className="text-[9.5px] text-ink-soft/55">{g.hint}</span>}
                <span className="h-px flex-1 bg-line/60" />
              </div>
              {g.items.map((f) => (
                <ForeshadowItem
                  key={f.id}
                  f={f}
                  maxIndex={maxIndex}
                  nextFree={nextFree}
                  expanded={expanded === f.id}
                  onToggle={() => setExpanded(expanded === f.id ? null : f.id!)}
                  onDeleted={() => setExpanded(null)}
                />
              ))}
            </div>
          ))}
        </div>
      )}

      <NextStepBar
        step="✦ 伏笔"
        to="/manuscript"
        nextLabel="⑦ 正文"
        items={[
          { label: '没有逾期的', ok: counts.late === 0 },
          { label: '每条都定了回收章', ok: counts.all > 0 && missingPlan.length === 0 },
          { label: '没有一章堆 3 条以上', ok: crowdedByChapter.size === 0 },
        ]}
      />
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