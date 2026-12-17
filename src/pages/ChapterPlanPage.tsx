import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as GridKeyEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'
import { chaptersOf, projectById } from '../db/queries'
import type { ChapterRow, ID, TrashRow } from '../db/types'
import { RequireProject } from '../components/RequireProject'
import { CharacterPicker } from '../components/CharacterPicker'
import { ConfirmButton } from '../components/ConfirmButton'
import { DirectionRuler } from '../components/DirectionRuler'
import { PageSkeleton, Badge, Btn, EmptyHint, Input, PageHeader, Section, Select, Textarea } from '../components/ui'
import { NextStepBar } from '../components/NextStepBar'
import { ScrollFade } from '../components/ScrollFade'
import { useApp } from '../store/app'
import { HOOK_TYPES, PLEASURE_TYPES } from '../lib/options'
import { countWords, computeAlarms, DEFAULT_ALARMS, type AlarmConfig } from '../lib/rules'
import { TRASH_DAYS, daysLeft, listTrash, purgeTrash, restoreChapter, trashChapter } from '../lib/trash'
import { groupByVolume, volumeLabel, volumeRange, chapterWordsFallback } from '../lib/volumes'
import { chapterDirectionHint } from '../lib/directionBrief'
import { reorderChapters } from '../lib/renumber'
import { toast } from '../lib/toast'

const cell = 'w-full rounded-md border border-transparent bg-transparent px-1.5 py-1 text-xs outline-none transition-[color,background-color,border-color,box-shadow,transform,opacity] hover:border-line focus:border-brand focus:bg-surface placeholder:text-ink-soft/85'
// 表头下沿的线和投影写在 .head-sticky 里（见 index.css）：thead 自己不 sticky，
// 用 thead 的 border-b 会跟着内容一起滚走，切断的行就顶到表头字底下了。
const th = 'head-sticky whitespace-nowrap px-2 py-2 text-left text-xs font-medium text-ink-soft'
// 表头单元格：黏住顶部且底色不透明，否则行内容会从字底下穿过去
const ths = `${th} sticky top-0 z-20 bg-paper`

/** 窗口化的行高：必须和真正渲染出来的高度一致，占位行才算得准 */
const ROW_H = 48
const HEAD_H = 36
/** 一屏至少先铺这么多行，滚动时再按窗口换 */
const WIN = 80

/** 窄屏只渲染卡片、宽屏只渲染表格：两边都挂等于把 DOM 翻倍 */
function useIsWide() {
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 768px)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)')
    const on = () => setWide(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return wide
}

/** 节奏带一段最多画这么多章：再密一格不到 2px，看着像条脏线。超出的分段翻页看 */
const STRIP_MAX = 240

function ChapterPlanInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  const globalAlarms = useApp((s) => s.alarms)
  const navigate = useNavigate()

  const chapters = useLiveQuery(
    () => chaptersOf(projectId),
    [projectId],
  )
  const characters = useLiveQuery(
    () => db.characters.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  const volumes = useLiveQuery(
    () => db.volumes.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  const project = useLiveQuery(() => projectById(projectId), [projectId])
  /** 细纲的钩子 / 爽点要跟方向页定的主线对得上，这里只在偏了的时候提一句 */
  const dir = useLiveQuery(() => db.direction.get(projectId), [projectId])
  // 有效阈值 = 默认 → 全局 → 本书覆盖；本书没单独调过就跟全局走
  const alarmsCfg = useMemo(
    () => ({ ...DEFAULT_ALARMS, ...globalAlarms, ...(project?.alarms ?? {}) }),
    [globalAlarms, project],
  )
  const patchProjectAlarms = async (patch: Partial<AlarmConfig>) => {
    await db.projects.update(projectId, {
      alarms: { ...(project?.alarms ?? {}), ...patch },
      updatedAt: Date.now(),
    })
  }
  const trash = useLiveQuery(() => listTrash(projectId), [projectId], [] as TrashRow[])

  const [importing, setImporting] = useState(false)
  const [importText, setImportText] = useState('')
  const [showCfg, setShowCfg] = useState(false)
  const [showTrash, setShowTrash] = useState(false)
  const [alarmFilter, setAlarmFilter] = useState<'all' | 'red' | 'yellow'>('all')
  const [q, setQ] = useState('')
  const [flash, setFlash] = useState<number | null>(null)
  const dragId = useRef<number | null>(null)

  const sorted = useMemo(
    () => [...(chapters ?? [])].sort((a, b) => a.index - b.index),
    [chapters],
  )
  const alarms = useMemo(
    () => computeAlarms(sorted, characters ?? [], alarmsCfg),
    [sorted, characters, alarmsCfg],
  )
  const reds = alarms.filter((a) => a.level === 'red').length
  const totalWords = sorted.reduce((s, c) => s + countWords(c.content), 0)
  const targetSum = sorted.reduce((s, c) => s + (c.wordTarget || 0), 0)
  const doneCount = sorted.filter((c) => c.status === 'done').length

  /** 细纲五件事各自写到第几章了 —— 分母是「已建的章」，不是目标章数 */
  const n = sorted.length
  const cover = useMemo(
    () => ({
      goal: sorted.filter((c) => !!(c.goal ?? '').trim()).length,
      conflict: sorted.filter((c) => !!(c.conflict ?? '').trim()).length,
      hook: sorted.filter((c) => !!c.hookType).length,
      pleasure: sorted.filter((c) => !!c.pleasureType).length,
      people: sorted.filter((c) => (c.characterIds ?? []).length > 0).length,
    }),
    [sorted],
  )

  /** 卷首章号：节奏带上给卷与卷之间留一道白缝 */
  const volumeStarts = useMemo(() => {
    const set = new Set<number>()
    ;(volumes ?? []).forEach((v) => {
      if (v.fromChapter != null && v.toChapter != null) set.add(Number(v.fromChapter))
    })
    return set
  }, [volumes])

  const indexById = useMemo(() => {
    const m = new Map<ID, number>()
    sorted.forEach((c, i) => m.set(c.id!, i))
    return m
  }, [sorted])

  const kw = q.trim().toLowerCase()
  const nameById = useMemo(() => {
    const m = new Map<ID, string>()
    ;(characters ?? []).forEach((c) => m.set(c.id!, c.name))
    return m
  }, [characters])
  const visible = useMemo(() => {
    if (!kw) return sorted
    // 空格当「而且」：输入「第一卷 规矩」能同时命中，不必一次打全一整串
    const terms = kw.split(/\s+/).filter(Boolean)
    return sorted.filter((c) => {
      const hay = [
        String(c.index),
        c.title ?? '',
        c.goal ?? '',
        c.conflict ?? '',
        (c.characterIds ?? []).map((id) => nameById.get(id) ?? '').join(' '),
      ]
        .join(' ')
        .toLowerCase()
      return terms.every((t) => hay.includes(t))
    })
  }, [sorted, kw, nameById])

  const grouped = useMemo(
    () => groupByVolume(visible, volumes ?? []),
    [visible, volumes],
  )
  const hasRanges = (volumes ?? []).some((v) => v.fromChapter != null && v.toChapter != null)
  // 搜的时候，一卷都没命中的不占地方
  const shownGroups = kw ? grouped.filter((g) => g.chapters.length > 0) : grouped

  // —— 细纲表窗口化 ——
  // 两千章全量渲染要建 18 万个 DOM 节点、首屏几秒；这里只渲染视口附近的行，
  // 上下各用一条撑高行占位。行高固定（人物列已收成单行），占位才准。
  const wide = useIsWide()
  const layout = useMemo(() => {
    const starts: number[] = []
    const tops: number[] = [0]
    let total = 0
    let height = 0
    for (const g of shownGroups) {
      starts.push(total)
      if (hasRanges) {
        total++
        height += HEAD_H
        tops.push(height)
      }
      for (let i = 0; i < g.chapters.length; i++) {
        total++
        height += ROW_H
        tops.push(height)
      }
    }
    return { starts, tops, total, height }
  }, [shownGroups, hasRanges])

  const [win, setWin] = useState({ s: 0, e: WIN })
  const [stripPage, setStripPage] = useState(0)
  useEffect(() => setWin({ s: 0, e: WIN }), [kw, projectId])

  /** 新增章节后要跟着末尾走：只认落库后的 total，别用点击那一刻的旧值 */
  const tailRef = useRef<number | null>(null)
  useEffect(() => {
    const want = tailRef.current
    if (want == null) return
    setWin({ s: Math.max(0, layout.total - 12), e: layout.total + 1 })
    const t0 = performance.now()
    const focusNew = () => {
      const tr = document.querySelector<HTMLElement>(`table tbody tr[data-ch="${want}"]`)
      if (tr) {
        tailRef.current = null
        tr.scrollIntoView({ block: 'nearest' })
        tr.querySelector<HTMLInputElement>('input')?.focus()
        return
      }
      if (performance.now() - t0 < 1500) requestAnimationFrame(focusNew)
    }
    requestAnimationFrame(focusNew)
  }, [layout.total])

  const ws = Math.min(win.s, layout.total)
  const we = Math.min(Math.max(win.e, ws), layout.total)
  const topH = layout.tops[ws] ?? 0
  const botH = Math.max(0, layout.height - (layout.tops[we] ?? 0))

  /** 章号 → 扁平行号（含卷首分段行）。跳章、回车下移都要先知道它排第几 */
  const slotOf = (index: number) => {
    let acc = 0
    for (const g of shownGroups) {
      if (hasRanges) acc++
      const ci = g.chapters.findIndex((c) => c.index === index)
      if (ci >= 0) return acc + ci
      acc += g.chapters.length
    }
    return -1
  }

  const onTableScroll = (el: HTMLDivElement) => {
    const top = el.scrollTop
    const bottom = top + el.clientHeight
    let lo = 0
    let hi = layout.total
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (layout.tops[mid + 1] <= top) lo = mid + 1
      else hi = mid
    }
    let end = lo
    while (end < layout.total && layout.tops[end] < bottom + ROW_H * 6) end++
    const s = Math.max(0, lo - 6)
    setWin((w) => (w.s === s && w.e === end ? w : { s, e: end }))
  }

  if (!chapters || !characters || !volumes) return <PageSkeleton stats={4} main="h-64" rows={3} />

  const shownAlarms = alarms.filter((a) => alarmFilter === 'all' || a.level === alarmFilter)

  /** 第一处「有细纲但还没有正文」的章 —— 每天开工真正要点的那一下 */
  const nextDraft = sorted.find((c) => !(c.content ?? '').trim())

  const jumpTo = (index: number) => {
    const slot = slotOf(index)
    if (slot < 0) return
    // 跳过去的章可能不在节奏带当前这一段，先把带翻到那一段
    const ord = sorted.findIndex((c) => c.index === index)
    if (ord >= 0) setStripPage(Math.floor(ord / STRIP_MAX))
    // 目标行可能还没挂到 DOM 上：先把窗口挪过去，等它渲染出来再滚
    setWin({ s: Math.max(0, slot - 10), e: slot + 10 })
    setFlash(index)
    window.setTimeout(() => setFlash((f) => (f === index ? null : f)), 1500)
    requestAnimationFrame(() =>
      document.getElementById(`ch-${index}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }),
    )
  }

  const addChapter = async () => {
    const next = sorted.length ? sorted[sorted.length - 1].index + 1 : 1
    await db.chapters.add({
      projectId,
      index: next,
      title: '',
      goal: '',
      conflict: '',
      hookType: '',
      pleasureType: '',
      characterIds: [],
      wordTarget: chapterWordsFallback(project?.chapterWords ?? 0),
      content: '',
      status: 'draft',
      storyDay: null,
      createdAt: now(),
      updatedAt: now(),
    } as ChapterRow)

    // 新行要等 liveQuery 推上来才算数：记下它，total 一变就把窗口落到末尾并聚焦（见下）
    tailRef.current = next
  }

  const save = (id: ID, patch: Partial<ChapterRow>) =>
    db.chapters.update(id, { ...patch, updatedAt: Date.now() })

  const move = async (fromId: number | null, toId: number) => {
    if (fromId == null || fromId === toId) return
    const list = [...sorted]
    const from = list.findIndex((c) => c.id === fromId)
    const to = list.findIndex((c) => c.id === toId)
    if (from < 0 || to < 0) return
    const [moved] = list.splice(from, 1)
    list.splice(to, 0, moved)
    // 章号是全库的锚（卷区间、伏笔埋/收、追读表、人物与名词首章都按它引用），
    // 重排不是「改一章的序号」，是把整套引用一起搬 —— 交给 renumber 在同一个事务里做。
    const res = await reorderChapters(projectId, list.map((c) => c.id!))
    res.warnings.forEach((w) => toast(w, 'error'))
  }

  /** 手机卡片的上/下移：按全量顺序走，搜索过滤时也不会跳错 */
  const moveBy = (id: number, delta: -1 | 1) => {
    const i = indexById.get(id)
    if (i == null) return
    const j = i + delta
    if (j < 0 || j >= sorted.length) return
    move(id, sorted[j].id!)
  }

  const runImport = async () => {
    const lines = importText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
    if (!lines.length) return
    let next = sorted.length ? sorted[sorted.length - 1].index + 1 : 1
    const rows: ChapterRow[] = lines.map((line) => {
      const p = line.split(/\t|\|/).map((s) => s.trim())
      const row: ChapterRow = {
        projectId,
        index: next++,
        title: p[0] ?? '',
        goal: p[1] ?? '',
        conflict: p[2] ?? '',
        hookType: (HOOK_TYPES as readonly string[]).includes(p[3] ?? '') ? p[3] : '',
        pleasureType: (PLEASURE_TYPES as readonly string[]).includes(p[4] ?? '') ? p[4] : '',
        characterIds: [],
        wordTarget: Number(p[5]) || chapterWordsFallback(project?.chapterWords ?? 0),
        content: '',
        status: 'draft',
        storyDay: null,
        createdAt: now(),
        updatedAt: now(),
      }
      return row
    })
    await db.chapters.bulkAdd(rows)
    setImportText('')
    setImporting(false)
  }

  /** 表格里按 Enter：先把这一格存进库，再跳到下一行的同一列。
      Tab 不拦 —— 浏览器本来就按 DOM 顺序走，每走一格触发一次 onBlur 保存。
      中间夹着卷段头（没有 input），得往下找到真正有输入框的那一行。 */
  const onGridKey = (e: GridKeyEvent<HTMLTableElement>) => {
    if (e.key !== 'Enter') return
    const el = e.target
    if (!(el instanceof HTMLInputElement)) return
    e.preventDefault()
    const td = el.closest('td')
    const tr = el.closest('tr')
    if (!td || !tr) return
    const col = Array.prototype.indexOf.call(tr.children, td)
    const rows = tr.parentElement ? Array.from(tr.parentElement.children) : []
    let nextInput: HTMLInputElement | null = null
    for (let i = rows.indexOf(tr) + 1; i < rows.length; i++) {
      const tdNext = (rows[i] as HTMLElement).children[col] as HTMLElement | undefined
      const inp = tdNext?.querySelector<HTMLInputElement>('input')
      if (inp) {
        nextInput = inp
        break
      }
    }
    el.blur() // 触发 onBlur 里的 save
    if (nextInput) {
      nextInput.focus()
      nextInput.select()
      return
    }
    // 已经是最后一章：回车直接续下一章；新行落库后由 tailRef 效果滚到末尾并聚焦首格
    const lastChapter = sorted[sorted.length - 1]
    if (lastChapter && lastChapter.index === Number(tr.dataset.ch ?? 0)) {
      void addChapter()
      return
    }
    // 走到窗口边界了：把窗口往前推一屏，再把焦点交给下一章同一列
    const cur = Number(tr.dataset.ch ?? 0)
    const slot = slotOf(cur)
    if (slot < 0) return
    setWin({ s: Math.max(0, slot - 20), e: slot + WIN })
    requestAnimationFrame(() => {
      const next = document.querySelector<HTMLInputElement>(
        `table tbody tr[data-ch="${cur + 1}"] td:nth-child(${col + 1}) input`,
      )
      next?.focus()
      next?.select()
    })
  }

  const stripPages = Math.max(1, Math.ceil(sorted.length / STRIP_MAX))
  const sp = Math.min(stripPage, stripPages - 1)
  const strip = sorted.slice(sp * STRIP_MAX, (sp + 1) * STRIP_MAX).map((c) => {
    const hasHook = !!c.hookType
    const hasPle = !!c.pleasureType
    const blank = !(c.title ?? '').trim() && !(c.goal ?? '').trim() && !(c.conflict ?? '').trim() && !hasHook && !hasPle && !(c.content ?? '').trim()
    const cls = blank
      ? 'bg-line'
      : hasHook && hasPle
        ? 'bg-brand'
        : hasHook || hasPle
          ? 'bg-brand/40'
          : 'bg-amber-400/70'
    return {
      id: c.id!,
      index: c.index,
      cls,
      start: volumeStarts.has(c.index),
      title: `第 ${c.index} 章 · ${c.title || '未命名'} · 钩子 ${c.hookType || '无'} · 爽点 ${c.pleasureType || '无'}${c.status === 'done' ? ' · 定稿' : ''}`,
    }
  })

  return (
    <div className="space-y-4">
      <PageHeader
        step="⑤"
        title="细纲"
        desc="一章一行。这一页是全系统价值最高的一页：节奏断了、人物丢了，这里先亮灯。表比屏幕宽，可以横向滑看右边的列。"
        actions={
          <>
            <Btn onClick={() => setShowTrash((v) => !v)}>
              回收站{trash.length ? ` (${trash.length})` : ''}
            </Btn>
            <Btn onClick={() => setShowCfg((v) => !v)}>报警阈值</Btn>
            <Btn onClick={() => setImporting(true)}>批量粘贴</Btn>
            <Btn variant="primary" onClick={addChapter}>
              + 新增章节
            </Btn>
          </>
        }
      />

      <DirectionRuler projectId={projectId} note="每章的钩子/爽点尽量贴着这条主线" />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          {
            label: '章节数',
            value: sorted.length,
            hint: doneCount ? `定稿 ${doneCount}/${sorted.length}` : '还没定稿',
            tone: 'text-ink',
          },
          {
            label: '累计字数',
            value: totalWords.toLocaleString(),
            hint: targetSum ? `目标合计 ${targetSum.toLocaleString()}` : '目标字数未填',
            tone: 'text-ink',
          },
          {
            label: '红色报警',
            value: reds,
            hint: reds ? '结构性风险，先改这里' : '没有硬伤',
            tone: reds ? 'text-danger-ink' : 'text-ink',
          },
          {
            label: '黄色提醒',
            value: alarms.length - reds,
            hint: '看一眼就好，不必逐条改',
            tone: 'text-warn-ink-soft',
          },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border border-line bg-surface px-4 py-3">
            <div className="text-xs text-ink-soft">{s.label}</div>
            <div className={`mt-0.5 text-stat font-semibold tabular-nums ${s.tone}`}>{s.value}</div>
            <div className="mt-0.5 text-xs text-ink-soft/85">{s.hint}</div>
          </div>
        ))}
      </div>

      {sorted.length > 0 && (
        <Section
          title="节奏带"
          desc="一格一章。实色 = 钩子和爽点都有；浅色 = 只有一样；土黄 = 两样都空；灰 = 这一章还没填。点一格跳过去。"
          actions={
            nextDraft ? (
              <Btn variant="outline" onClick={() => navigate(`/manuscript?index=${nextDraft.index}`)}>
                写第 {nextDraft.index} 章 →
              </Btn>
            ) : undefined
          }
        >
          <div className="flex h-7 items-stretch justify-start gap-[2px]">
            {strip.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => jumpTo(s.index)}
                title={s.title}
                aria-label={s.title}
                className={`min-w-[3px] flex-1 rounded-[1px] ${sorted.length > 12 ? 'max-w-[32px] ' : ''}${s.cls} ${
                  s.start ? 'border-l-2 border-surface' : ''
                } transition-[opacity,box-shadow] hover:opacity-70 focus-visible:ring-1 focus-visible:ring-ink/40 ${
                  flash === s.index ? 'ring-1 ring-ink/40' : ''
                }`}
              />
            ))}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-soft">
            <span>目标 {cover.goal}/{n}</span>
            <span>冲突 {cover.conflict}/{n}</span>
            <span>钩子 {cover.hook}/{n}</span>
            <span>爽点 {cover.pleasure}/{n}</span>
            <span>人物 {cover.people}/{n}</span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-soft/85">
            <span className="flex items-center gap-1">
              <i className="inline-block h-2 w-2 rounded-[1px] bg-brand" />
              钩 + 爽
            </span>
            <span className="flex items-center gap-1">
              <i className="inline-block h-2 w-2 rounded-[1px] bg-brand/40" />
              只有一样
            </span>
            <span className="flex items-center gap-1">
              <i className="inline-block h-2 w-2 rounded-[1px] bg-amber-400/70" />
              两样都空
            </span>
            <span className="flex items-center gap-1">
              <i className="inline-block h-2 w-2 rounded-[1px] bg-line" />
              空白行
            </span>
            {hasRanges && <span className="text-ink-soft/85">竖白缝 = 换卷</span>}
            {sorted.length > STRIP_MAX && (
              <span className="flex items-center gap-2 text-warn-ink-soft">
                <button type="button" onClick={() => setStripPage(Math.max(0, sp - 1))} disabled={sp === 0} className="underline-offset-2 hover:underline disabled:opacity-40">
                  往前一段
                </button>
                <span className="tabular-nums text-ink-soft">
                  第 {sorted[sp * STRIP_MAX].index}–{sorted[Math.min(sorted.length, (sp + 1) * STRIP_MAX) - 1].index} 章 / 共 {sorted.length} 章
                </span>
                <button type="button" onClick={() => setStripPage(sp + 1)} disabled={sp >= stripPages - 1} className="underline-offset-2 hover:underline disabled:opacity-40">
                  往后一段
                </button>
              </span>
            )}
          </div>
        </Section>
      )}

      {showCfg && (
        <Section title="报警阈值" desc="不同频道容忍度不同，按自己的节奏调。改完立即生效。">
          <div className="grid gap-4 sm:grid-cols-4">
            {[
              { key: 'noPleasure' as const, label: '连续 N 章无爽点 → 红' },
              { key: 'noHook' as const, label: '连续 N 章无钩子 → 红' },
              { key: 'charGap' as const, label: '人物消失 N 章 → 黄' },
            ].map((f) => (
              <label key={f.key} className="block">
                <span className="mb-1 block text-xs text-ink-soft">{f.label}</span>
                <Input
                  type="number"
                  value={alarmsCfg[f.key]}
                  onChange={(e) => void patchProjectAlarms({ [f.key]: Number(e.target.value) || 1 })}
                />
              </label>
            ))}
            <label className="block">
              <span className="mb-1 block text-xs text-ink-soft">字数偏离目标 ±%</span>
              <Input
                type="number"
                value={Math.round(alarmsCfg.wordDeviation * 100)}
                onChange={(e) => void patchProjectAlarms({ wordDeviation: (Number(e.target.value) || 1) / 100 })}
              />
            </label>
          </div>
        </Section>
      )}

      <Section
        title="报警"
        desc="红 = 结构性风险，必须改；黄 = 需要看一眼。"
        actions={
          <div className="flex items-center gap-2">
            {alarms.length > 6 && (
              <div className="flex items-center gap-0.5 rounded-lg border border-line p-0.5">
                {(
                  [
                    ['all', `全部 ${alarms.length}`],
                    ['red', `红 ${reds}`],
                    ['yellow', `黄 ${alarms.length - reds}`],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    onClick={() => setAlarmFilter(k)}
                    className={`rounded-md px-2 py-0.5 text-xs transition-colors ${
                      alarmFilter === k ? 'bg-paper-deep text-ink' : 'text-ink-soft hover:text-ink'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            <span className="text-xs text-ink-soft">
              {alarms.length ? `${shownAlarms.length} 条` : '全部通过'}
            </span>
          </div>
        }
      >
        {alarms.length === 0 ? (
          <div className="rounded-lg border border-dashed border-line px-4 py-6 text-center text-xs text-ink-soft">
            没有报警。节奏干净。
          </div>
        ) : shownAlarms.length === 0 ? (
          <div className="rounded-lg border border-dashed border-line px-4 py-6 text-center text-xs text-ink-soft">
            这个筛选下没有条目。
          </div>
        ) : (
          <div className="space-y-2">
            {shownAlarms.map((a) => {
              const action =
                a.chapterIndex != null
                  ? { label: `去第 ${a.chapterIndex} 章`, to: `/manuscript?index=${a.chapterIndex}` }
                  : (a.goto ?? null)
              return (
                <div
                  key={a.id}
                  className={`rounded-lg border px-3 py-2 ${
                    a.level === 'red' ? 'border-danger-line bg-danger-bg/70' : 'border-warn-line bg-warn-bg/70'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div
                        className={`text-xs font-medium ${
                          a.level === 'red' ? 'text-danger-ink-strong' : 'text-warn-ink-soft'
                        }`}
                      >
                        {a.title}
                      </div>
                      <div className="mt-0.5 text-xs leading-relaxed text-ink-soft">{a.detail}</div>
                    </div>
                    {action && (
                      <button
                        onClick={() => navigate(action.to)}
                        className="tap active:bg-paper-deep inline-flex h-6 shrink-0 items-center rounded-md px-2 text-xs text-ink-soft transition-[color,background-color,border-color,box-shadow,transform,opacity] hover:bg-surface hover:text-ink"
                      >
                        {action.label} →
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </Section>

      {importing && (
        <Section
          title="批量粘贴细纲"
          desc="每行一章，用 | 或 Tab 分隔：标题 | 本章目标 | 核心冲突 | 钩子类型 | 爽点类型 | 目标字数。列可留空。"
          actions={
            <div className="flex gap-2">
              <Btn variant="ghost" onClick={() => setImporting(false)}>
                取消
              </Btn>
              <Btn variant="primary" onClick={runImport}>
                导入
              </Btn>
            </div>
          }
        >
          <Textarea
            rows={8}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder={'报修单上的名字|确立规则|陈默 vs 第一张报修单|危机|揭秘|2000\n721 户没有人|抛出核心谜团|陈默 vs 物业经理|悬念|揭秘|2000'}
            className="font-mono text-xs"
          />
        </Section>
      )}

      {showTrash && (
        <Section
          title="回收站"
          desc={`删章不会真删，正文整章存在这里，${TRASH_DAYS} 天内随时可恢复。恢复时原章号空着就回原位，否则排到最后。`}
          actions={<span className="text-xs text-ink-soft">{trash.length ? `${trash.length} 章` : '空的'}</span>}
        >
          {trash.length === 0 ? (
            <div className="rounded-lg border border-dashed border-line px-4 py-6 text-center text-xs text-ink-soft">
              回收站是空的。
            </div>
          ) : (
            <div className="space-y-2">
              {[...trash]
                .sort((a, b) => b.deletedAt - a.deletedAt)
                .map((t) => (
                  <div
                    key={t.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs">
                        <span className="text-ink-soft/85">原第 {t.index} 章</span>
                        <span className="ml-2 font-medium">{t.chapter.title || '未命名'}</span>
                      </div>
                      <div className="mt-0.5 text-xs text-ink-soft">
                        {countWords(t.chapter.content).toLocaleString()} 字 · 删于{' '}
                        {new Date(t.deletedAt).toLocaleString('zh-CN', { hour12: false })} · 还剩{' '}
                        {daysLeft(t)} 天
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Btn
                        variant="ghost"
                        onClick={async () => {
                          const at = await restoreChapter(t.id!)
                          if (at != null) {
                            setShowTrash(false)
                            navigate(`/manuscript?index=${at}`)
                          }
                        }}
                      >
                        恢复到第 {t.index} 章
                      </Btn>
                      <ConfirmButton
                        onConfirm={() => purgeTrash(t.id!)}
                        confirmText="彻底删除"
                        title="彻底删除这一章（不可恢复）"
                        className="rounded-md px-1.5 py-0.5 text-xs text-ink-soft/85 hover:text-danger-ink"
                      />
                    </div>
                  </div>
                ))}
            </div>
          )}
        </Section>
      )}

      {sorted.length === 0 ? (
        <EmptyHint>还没有细纲。新增一章，或者用「批量粘贴」把 Excel 里的细纲表贴进来。</EmptyHint>
      ) : (
        <>
          {/* 章多了才给搜索：十几章一屏就看完了，加个框反而是噪音 */}
          {sorted.length > 24 && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-ink-soft">
                共 {sorted.length} 章
                {kw && ` · 匹配 ${visible.length} 章`}
                {hasRanges && ' · 已按卷分段'}
              </div>
              <div className="w-full sm:w-64">
                <Input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="搜章号 / 标题 / 目标 / 冲突 / 人物"
                />
              </div>
            </div>
          )}

          {visible.length === 0 ? (
            <EmptyHint>
              没有匹配「{q}」的章。换个词，或者清空搜索框。
            </EmptyHint>
          ) : null}

          {/* 表格最窄 1180px，手机只能横向扒着看。窄屏换成一行一章的卡片，字段照样能改 */}
          {visible.length > 0 && (
          <>
          {!wide && (
          <div className="space-y-2 md:hidden">
            {shownGroups.map((g, gi) => (
              <Fragment key={g.volume?.id ?? `rest-${gi}`}>
                {hasRanges && (
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 px-1 pt-2 text-xs text-ink-soft">
                    <span className="font-medium text-ink">
                      {g.volume ? volumeLabel(g.volume) : '未分卷'}
                    </span>
                    <span>
                      {g.volume ? `${volumeRange(g.volume)} · ` : ''}
                      {g.chapters.length} 章
                      {g.chapters.length === 0 && ' · 这一段还没有细纲'}
                    </span>
                  </div>
                )}
                {g.chapters.map((row) => {
                  const words = countWords(row.content)
                  const trueIdx = indexById.get(row.id!) ?? 0
                  return (
                    <div
                      key={row.id}
                      id={`ch-${row.index}`}
                      className={`rounded-xl border px-3 py-2.5 transition-colors ${
                        flash === row.index ? 'border-brand/45 bg-brand/[0.04]' : 'border-line bg-surface'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span className="w-5 shrink-0 text-xs tabular-nums text-ink-soft/85">{row.index}</span>
                        <input
                          className="min-w-0 flex-1 border-0 bg-transparent text-[13.5px] font-medium text-ink outline-none placeholder:text-ink-soft/85"
                          defaultValue={row.title ?? ''}
                          placeholder="未命名"
                          onBlur={(e) => e.target.value !== row.title && save(row.id!, { title: e.target.value })}
                        />
                        {/* 表格那边靠拖拽排序，触屏拖不动 HTML5 DnD，这里给两个箭头 */}
                        <div className="flex shrink-0 items-center">
                          <button
                            onClick={() => moveBy(row.id!, -1)}
                            disabled={trueIdx === 0}
                            title="上移一章"
                            className="h-7 w-6 rounded text-[13px] leading-none text-ink-soft/85 hover:bg-paper-deep disabled:opacity-20"
                          >
                            ↑
                          </button>
                          <button
                            onClick={() => moveBy(row.id!, 1)}
                            disabled={trueIdx === sorted.length - 1}
                            title="下移一章"
                            className="h-7 w-6 rounded text-[13px] leading-none text-ink-soft/85 hover:bg-paper-deep disabled:opacity-20"
                          >
                            ↓
                          </button>
                        </div>
                        <button
                          onClick={() => save(row.id!, { status: row.status === 'done' ? 'draft' : 'done' })}
                          className="shrink-0"
                        >
                          {row.status === 'done' ? <Badge tone="brand">定稿</Badge> : <Badge>草稿</Badge>}
                        </button>
                      </div>

                      <div className="mt-2 space-y-1.5 pl-7">
                        <label className="flex items-baseline gap-2">
                          <span className="w-9 shrink-0 text-xs text-ink-soft/85">目标</span>
                          <input
                            className="min-w-0 flex-1 rounded-md border border-line/70 bg-paper/40 px-1.5 py-1 text-xs text-ink outline-none focus:border-brand"
                            defaultValue={row.goal ?? ''}
                            placeholder="这一章要做什么"
                            onBlur={(e) => e.target.value !== row.goal && save(row.id!, { goal: e.target.value })}
                          />
                        </label>
                        <label className="flex items-baseline gap-2">
                          <span className="w-9 shrink-0 text-xs text-ink-soft/85">冲突</span>
                          <input
                            className="min-w-0 flex-1 rounded-md border border-line/70 bg-paper/40 px-1.5 py-1 text-xs text-ink outline-none focus:border-brand"
                            defaultValue={row.conflict ?? ''}
                            placeholder="谁和谁冲突"
                            onBlur={(e) => e.target.value !== row.conflict && save(row.id!, { conflict: e.target.value })}
                          />
                        </label>
                        <div className="flex items-baseline gap-2">
                          <span className="w-9 shrink-0 text-xs text-ink-soft/85">钩爽</span>
                          <Select
                            className={`min-w-0 flex-1 rounded-md border border-line/70 bg-paper/40 px-1 py-1 text-xs outline-none ${row.hookType ? '' : 'text-ink-soft/85'}`}
                            value={row.hookType}
                            onChange={(e) => save(row.id!, { hookType: e.target.value })}
                          >
                            <option value="">钩子 · 无</option>
                            {HOOK_TYPES.map((h) => (
                              <option key={h} value={h}>
                                {h}
                              </option>
                            ))}
                          </Select>
                          <Select
                            className={`min-w-0 flex-1 rounded-md border border-line/70 bg-paper/40 px-1 py-1 text-xs outline-none ${row.pleasureType ? '' : 'text-ink-soft/85'}`}
                            value={row.pleasureType}
                            onChange={(e) => save(row.id!, { pleasureType: e.target.value })}
                          >
                            <option value="">爽点 · 无</option>
                            {PLEASURE_TYPES.map((h) => (
                              <option key={h} value={h}>
                                {h}
                              </option>
                            ))}
                          </Select>
                        </div>
                        {(() => {
                          const hint = chapterDirectionHint(dir, row)
                          if (!hint || !hint.drift) return null
                          return (
                            <p className="pl-11 text-xs leading-[1.6] text-warn-ink-soft/90">
                              方向不一致：{hint.text}
                            </p>
                          )
                        })()}
                        <div className="flex items-center gap-2">
                          <span className="w-9 shrink-0 text-xs text-ink-soft/85">人物</span>
                          <div className="min-w-0 flex-1">
                            <CharacterPicker
                              label={`第 ${row.index} 章 出场人物`}
                              characters={characters}
                              value={row.characterIds ?? []}
                              onChange={(ids) => save(row.id!, { characterIds: ids })}
                            />
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-soft/85">
                          <span className="flex items-center gap-1">
                            故事天
                            <input
                              type="number"
                              className="w-11 rounded border border-line/70 bg-paper/40 px-1 py-0.5 text-xs tabular-nums outline-none focus:border-brand"
                              defaultValue={row.storyDay ?? ''}
                              placeholder="—"
                              onBlur={(e) =>
                                Number(e.target.value || 0) !== (row.storyDay ?? 0) &&
                                save(row.id!, { storyDay: e.target.value === '' ? null : Number(e.target.value) })
                              }
                            />
                          </span>
                          <span className="flex items-center gap-1">
                            目标
                            <input
                              type="number"
                              className="w-14 rounded border border-line/70 bg-paper/40 px-1 py-0.5 text-xs tabular-nums outline-none focus:border-brand"
                              defaultValue={row.wordTarget}
                              onBlur={(e) =>
                                Number(e.target.value) !== row.wordTarget &&
                                save(row.id!, { wordTarget: Number(e.target.value) || 0 })
                              }
                            />
                            字
                          </span>
                          <span className="tabular-nums">实写 {words || '—'}</span>
                          <ConfirmButton
                            title={`删除第 ${row.index} 章（进回收站，7 天内可恢复）`}
                            onConfirm={() => trashChapter(row.id!)}
                            confirmText="移至回收站"
                            confirmClassName="inline-flex h-6 items-center whitespace-nowrap rounded-md border border-danger-line-strong bg-danger-bg px-2 text-xs text-danger-ink"
                            className="ml-auto inline-flex h-6 items-center rounded-md px-1.5 text-xs text-ink-soft/85 hover:text-danger-ink"
                          />
                        </div>
                      </div>
                    </div>
                  )
                })}
              </Fragment>
            ))}
          </div>
          )}

          {wide && (
          <div className="overflow-hidden rounded-xl border border-line bg-surface md:block">
          {/* 表头要黏住就得让表格自己滚：外层限高 + overflow-auto，thead 的单元格 sticky top-0。
              页面滚动照常，只是鼠标停在表上时滚的是表——长表时不用一路滚回顶部看列名。 */}
          {/* 高度跟着视口走，但不许小于 16rem（约 7 行）也不许高过 48rem：
              矮窗口下拉大留白会把表体挤成两三行，宽屏上又没必要一路滚下去。
              用 dvh 而不是 vh —— 手机地址栏收起时 vh 不跟着变。 */}
          <ScrollFade
            onScroll={onTableScroll}
            className="max-h-[clamp(16rem,calc(100dvh-18rem),48rem)] overflow-auto overscroll-contain thin-scroll"
          >
            <table className="w-full min-w-[1180px] border-collapse" onKeyDown={onGridKey}>
              <thead className="border-b border-line">
                <tr>
                  <th className={`${th} sticky top-0 left-0 z-30 w-10 bg-paper`}>#</th>
                  <th className={`${th} sticky top-0 left-10 z-30 w-40 border-r border-line bg-paper`}>标题</th>
                  <th className={`${ths} w-14`}>故事天</th>
                  <th className={ths}>本章目标</th>
                  <th className={ths}>核心冲突</th>
                  <th className={`${ths} w-20`}>钩子</th>
                  <th className={`${ths} w-20`}>爽点</th>
                  <th className={`${ths} w-32`}>出场人物</th>
                  <th className={`${ths} w-20`}>目标字数</th>
                  <th className={`${ths} w-16`}>实写</th>
                  <th className={`${ths} w-16`}>状态</th>
                  <th className={`${ths} w-10`}>
                    <span className="sr-only">操作</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {topH > 0 && (
                  <tr aria-hidden style={{ height: topH }}>
                    <td colSpan={12} className="border-0 p-0" />
                  </tr>
                )}
                {shownGroups.map((g, gi) => {
                  // 只渲染窗口内的行；整卷都在窗口外就整块跳过
                  const base = layout.starts[gi] + (hasRanges ? 1 : 0)
                  const headIdx = layout.starts[gi]
                  const headIn = hasRanges && headIdx >= ws && headIdx < we
                  const from = Math.max(0, ws - base)
                  const to = Math.min(g.chapters.length, we - base)
                  if (to <= from && !headIn) return null
                  return (
                  <Fragment key={g.volume?.id ?? `rest-${gi}`}>
                    {hasRanges && headIn && (
                      <tr className="bg-paper-deep/45" style={{ height: HEAD_H }}>
                        <td colSpan={12} className="px-2 py-2">
                          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-ink-soft">
                            <span className="text-xs font-medium text-ink">
                              {g.volume ? volumeLabel(g.volume) : '未分卷'}
                            </span>
                            {g.volume ? (
                              <span className="text-ink-soft/85">{volumeRange(g.volume)}</span>
                            ) : (
                              <span className="text-ink-soft/85">不在任何卷的章范围里</span>
                            )}
                            <span>{g.chapters.length} 章</span>
                            {g.chapters.length > 0 && (
                              <span className="tabular-nums">
                                目标 {g.chapters.reduce((s, c) => s + (c.wordTarget || 0), 0).toLocaleString()} 字 ·
                                实写 {g.chapters.reduce((s, c) => s + countWords(c.content), 0).toLocaleString()} 字
                              </span>
                            )}
                            {g.volume && (
                              <span>
                                四件 {[g.volume.goal, g.volume.conflict, g.volume.climax, g.volume.hook].filter((x) => (x ?? '').trim()).length}/4
                              </span>
                            )}
                            {g.chapters.length === 0 && <span className="text-warn-ink-soft">这一卷的章范围里还没有细纲</span>}
                          </div>
                        </td>
                      </tr>
                    )}
                    {g.chapters.slice(from, to).map((row) => {
                      const words = countWords(row.content)
                      return (
                        <tr
                          key={row.id}
                          id={`ch-${row.index}`}
                          data-ch={row.index}
                          style={{ height: ROW_H }}
                          className={`group border-b border-line/70 transition-colors last:border-0 ${
                            flash === row.index ? 'bg-brand/[0.05]' : 'hover-row'
                          }`}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={() => {
                            if (kw) return
                            move(dragId.current, row.id!)
                            dragId.current = null
                          }}
                        >
                          <td
                            draggable={!kw}
                            onDragStart={() => (dragId.current = row.id!)}
                            className={`sticky left-0 z-10 bg-surface px-1 text-center text-xs text-ink-soft/85 group-hover-row ${
                              kw ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'
                            }`}
                            title={kw ? '搜索时不能拖动排序' : '拖动排序'}
                          >
                            {row.index}
                          </td>
                          <td className="sticky left-10 z-10 border-r border-line bg-surface px-1 group-hover-row">
                            <input
                              className={cell}
                              aria-label={`第 ${row.index} 章 标题`}
                              defaultValue={row.title ?? ''}
                              placeholder="未命名"
                              onBlur={(e) => e.target.value !== row.title && save(row.id!, { title: e.target.value })}
                            />
                          </td>
                          <td className="px-1">
                            <input
                              type="number"
                              className={cell}
                              aria-label={`第 ${row.index} 章 故事天`}
                              defaultValue={row.storyDay ?? ''}
                              placeholder="—"
                              onBlur={(e) =>
                                Number(e.target.value || 0) !== (row.storyDay ?? 0) &&
                                save(row.id!, { storyDay: e.target.value === '' ? null : Number(e.target.value) })
                              }
                            />
                          </td>
                          <td className="px-1">
                            <input
                              className={cell}
                              aria-label={`第 ${row.index} 章 本章目标`}
                              defaultValue={row.goal ?? ''}
                              placeholder="这一章要做什么"
                              onBlur={(e) => e.target.value !== row.goal && save(row.id!, { goal: e.target.value })}
                            />
                          </td>
                          <td className="px-1">
                            <input
                              className={cell}
                              aria-label={`第 ${row.index} 章 核心冲突`}
                              defaultValue={row.conflict ?? ''}
                              placeholder="谁和谁冲突"
                              onBlur={(e) => e.target.value !== row.conflict && save(row.id!, { conflict: e.target.value })}
                            />
                          </td>
                          <td className="px-1">
                            {(() => {
                              const h = chapterDirectionHint(dir, row)
                              return (
                                <Select
                                  className={`${cell} cursor-pointer ${row.hookType ? '' : 'bg-warn-bg'} ${
                                    h && h.drift ? 'border-l-2 border-l-warn-dot' : ''
                                  }`}
                                  aria-label={`第 ${row.index} 章 钩子类型`}
                                  title={h && h.drift ? `方向不一致：${h.text}` : undefined}
                                  value={row.hookType}
                                  onChange={(e) => save(row.id!, { hookType: e.target.value })}
                                >
                                  <option value="">无</option>
                                  {HOOK_TYPES.map((h2) => (
                                    <option key={h2} value={h2}>
                                      {h2}
                                    </option>
                                  ))}
                                </Select>
                              )
                            })()}
                          </td>
                          <td className="px-1">
                            <Select
                              className={`${cell} cursor-pointer ${row.pleasureType ? '' : 'bg-warn-bg'}`}
                              aria-label={`第 ${row.index} 章 爽点类型`}
                              value={row.pleasureType}
                              onChange={(e) => save(row.id!, { pleasureType: e.target.value })}
                            >
                              <option value="">无</option>
                              {PLEASURE_TYPES.map((h) => (
                                <option key={h} value={h}>
                                  {h}
                                </option>
                              ))}
                            </Select>
                          </td>
                          <td className="px-1">
                            <CharacterPicker
                              label={`第 ${row.index} 章 出场人物`}
                              characters={characters}
                              value={row.characterIds ?? []}
                              onChange={(ids) => save(row.id!, { characterIds: ids })}
                            />
                          </td>
                          <td className="px-1">
                            <input
                              type="number"
                              className={cell}
                              aria-label={`第 ${row.index} 章 目标字数`}
                              defaultValue={row.wordTarget}
                              onBlur={(e) => Number(e.target.value) !== row.wordTarget && save(row.id!, { wordTarget: Number(e.target.value) || 0 })}
                            />
                          </td>
                          <td className="px-2 text-xs text-ink-soft">{words || '—'}</td>
                          <td className="px-1">
                            <button
                              onClick={() => save(row.id!, { status: row.status === 'done' ? 'draft' : 'done' })}
                              className="w-full"
                            >
                              {row.status === 'done' ? <Badge tone="brand">定稿</Badge> : <Badge>草稿</Badge>}
                            </button>
                          </td>
                          <td className="px-1">
                            <ConfirmButton
                              title={`删除第 ${row.index} 章（进回收站，7 天内可恢复）`}
                              onConfirm={() => trashChapter(row.id!)}
                              confirmText="移至回收站"
                              confirmClassName="inline-flex h-6 items-center whitespace-nowrap rounded-md border border-danger-line-strong bg-danger-bg px-2 text-xs text-danger-ink hover:bg-danger-bg-strong"
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-xs text-ink-soft/85 transition-[color,background-color,border-color,box-shadow,transform,opacity] hover:bg-danger-bg hover:text-danger-ink sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100"
                            />
                          </td>
                        </tr>
                      )
                    })}
                  </Fragment>
                  )
                })}
                {botH > 0 && (
                  <tr aria-hidden style={{ height: botH }}>
                    <td colSpan={12} className="border-0 p-0" />
                  </tr>
                )}
              </tbody>
            </table>
          </ScrollFade>
          </div>
          )}
          </>
          )}

          {kw && (
            <div className="px-1 text-xs text-ink-soft/85">
              搜索时拖拽排序先关掉 —— 顺序只在全量列表里改才安全。
            </div>
          )}
        </>
      )}

      <NextStepBar
        step="⑤ 细纲"
        to="/manuscript"
        nextLabel="⑥ 正文"
        items={[
          { label: '每章都有目标', ok: n > 0 && cover.goal === n },
          { label: '钩子过半', ok: n > 0 && cover.hook >= n * 0.6 },
          { label: '爽点过半', ok: n > 0 && cover.pleasure >= n * 0.6 },
          { label: '没有红报警', ok: reds === 0 },
        ]}
        note="细纲要做到：每章都知道要干什么，钩子和爽点不连续断，没有红报警。别在细纲里写正文。"
      />
    </div>
  )
}

export function ChapterPlanPage() {
  return (
    <RequireProject>
      <ChapterPlanInner />
    </RequireProject>
  )
}

