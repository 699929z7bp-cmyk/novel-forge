import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'
import { projectsByRecent } from '../db/queries'
import { seedDemo } from '../db/seed'

import { useApp } from '../store/app'
import { Badge, Btn, Field, Input, PageHeader, Select } from '../components/ui'
import { wordsByProject, projectGroup, GROUP_LABEL, genreDistribution } from '../lib/stats'
import { deleteProject } from '../lib/projects'
import { directionProgress } from '../lib/direction'
import { projectStage } from '../lib/pipeline'
import { capacity, DEFAULT_OPS, todayStr, todayStatus } from '../lib/ops'
import { crossTodos } from '../lib/crossTodo'
import { toast } from '../lib/toast'
import type { ChapterRow, Project } from '../db/types'

/** 每本书左边那条色带：同一本书在列表里换位置也能一眼认出来 */
const STRIP = ['#0f6b62', '#b4791f', '#3f6b9c', '#8a5a86', '#a8562f']
const stripOf = (key: string | number) => {
  const s = String(key)
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 9973
  return STRIP[h % STRIP.length]
}

function agoOf(t?: number | null): string {
  if (!t) return '还没动笔'
  const m = Math.floor((Date.now() - t) / 60000)
  if (m < 1) return '刚刚'
  if (m < 60) return `${m} 分钟前`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h} 小时前`
  const d = Math.floor(h / 24)
  if (d < 30) return `${d} 天前`
  return new Date(t).toLocaleDateString('zh-CN')
}

type SortKey = 'updated' | 'words' | 'progress' | 'created'

interface PStat {
  words: number
  done: number
  total: number
  lastWrite: number
  lastEdit: number
  volumes: number
  settingFilled: number
  dirDone: number
  dirTotal: number
  opsDays: number
  todayWords: number
  monthWords: number
  overdue: number
}

const blank = (): PStat => ({
  words: 0,
  done: 0,
  total: 0,
  lastWrite: 0,
  lastEdit: 0,
  volumes: 0,
  settingFilled: 0,
  dirDone: 0,
  dirTotal: 10,
  opsDays: 0,
  todayWords: 0,
  monthWords: 0,
  overdue: 0,
})

export function ProjectsPage() {
  const navigate = useNavigate()
  const [confirmId, setConfirmId] = useState<number | null>(null)
  const currentProjectId = useApp((s) => s.currentProjectId)
  const setCurrentProject = useApp((s) => s.setCurrentProject)

  const [creating, setCreating] = useState(false)
  const [title, setTitle] = useState('')
  const [targetWords, setTargetWords] = useState(600000)
  const [dailyWords, setDailyWords] = useState(6000)
  const [busy, setBusy] = useState(false)

  const [q, setQ] = useState('')
  const [sort, setSort] = useState<SortKey>('updated')
  const [editId, setEditId] = useState<number | null>(null)
  const [form, setForm] = useState({ title: '', targetWords: 0, dailyWords: 0 })

  const projects = useLiveQuery(() => projectsByRecent(), [])
  const chapters = useLiveQuery(() => db.chapters.toArray(), [])
  const extras = useLiveQuery(async () => {
    const [dims, tls, fingers, chars, powers, terms, cons, nums, vols, dirs, ops, foreshadows] = await Promise.all([
      db.worldDims.toArray(),
      db.timeline.toArray(),
      db.goldenFingers.toArray(),
      db.characters.toArray(),
      db.powerSystems.toArray(),
      db.terms.toArray(),
      db.constraints.toArray(),
      db.numericFacts.toArray(),
      db.volumes.toArray(),
      db.direction.toArray(),
      db.opsDaily.toArray(),
      db.foreshadows.toArray(),
    ])
    return { dims, tls, fingers, chars, powers, terms, cons, nums, vols, dirs, ops, foreshadows }
  }, [])

  /** 一次算清每本书的进度、各阶段判断要用的计数，卡片里不再各算各的 */
  const view = useMemo(() => {
    const map = new Map<number, PStat>()
    const touch = (pid: number) => {
      let s = map.get(pid)
      if (!s) {
        s = blank()
        map.set(pid, s)
      }
      return s
    }
    const byProject = new Map<number, ChapterRow[]>()

    // 字数统一走 lib/stats，和总览同一个口径
    const words = wordsByProject(chapters ?? [])
    for (const [pid, n] of words) touch(pid).words = n

    for (const c of chapters ?? []) {
      const s = touch(c.projectId)
      s.total += 1
      if (c.status === 'done') s.done += 1
      if (c.writtenAt && c.writtenAt > s.lastWrite) s.lastWrite = c.writtenAt
      if (c.updatedAt > s.lastEdit) s.lastEdit = c.updatedAt
      const arr = byProject.get(c.projectId)
      if (arr) arr.push(c)
      else byProject.set(c.projectId, [c])
    }
    if (extras) {
      for (const v of extras.vols) touch(v.projectId).volumes += 1
      for (const d of extras.dims) touch(d.projectId).settingFilled += 1
      for (const x of extras.tls) touch(x.projectId).settingFilled += 1
      for (const x of extras.fingers) touch(x.projectId).settingFilled += 1
      for (const f of extras.foreshadows) {
        const chs = byProject.get(f.projectId) ?? []
        const maxIndex = chs.reduce((m, c) => Math.max(m, c.index), 0)
        if (!f.resolved && f.planChapter != null && f.planChapter <= maxIndex) touch(f.projectId).overdue += 1
      }
      for (const x of extras.chars) touch(x.projectId).settingFilled += 1
      for (const x of extras.terms) touch(x.projectId).settingFilled += 1
      for (const x of extras.cons) touch(x.projectId).settingFilled += 1
      for (const x of extras.nums) touch(x.projectId).settingFilled += 1
      for (const x of extras.powers) {
        // 力量体系只算「有层级」，空壳不算填了
        if ((x.tiers?.length ?? 0) > 0) touch(x.projectId).settingFilled += 1
      }
      for (const d of extras.dirs) {
        const p = directionProgress(d)
        const s = touch(d.projectId)
        s.dirDone = p.done
        s.dirTotal = p.total
      }
      const today = todayStr()
      const monthKey = today.slice(0, 7)
      for (const o of extras.ops) {
        const s = touch(o.projectId)
        s.opsDays += 1
        if (o.date === today) s.todayWords += o.words
        if (o.date.startsWith(monthKey)) s.monthWords += o.words
      }
    }
    return { map, byProject }
  }, [chapters, extras])

  const totalWords = useMemo(
    () => (projects ?? []).reduce((n, p) => n + (view.map.get(p.id!)?.words ?? 0), 0),
    [projects, view],
  )
  const totalDone = useMemo(
    () => (projects ?? []).reduce((n, p) => n + (view.map.get(p.id!)?.done ?? 0), 0),
    [projects, view],
  )
  const totalMonth = useMemo(
    () => (projects ?? []).reduce((n, p) => n + (view.map.get(p.id!)?.monthWords ?? 0), 0),
    [projects, view],
  )
  const genres = useMemo(() => genreDistribution(projects ?? []), [projects])

  /** 跨书今日红灯：口径走 crossTodo 纯函数，点击直达对应书对应页 */
  const todos = useMemo(() => {
    const books = (projects ?? []).map((p) => {
      const s = view.map.get(p.id!) ?? blank()
      return {
        projectId: p.id!,
        title: p.title,
        dailyWords: p.dailyWords,
        todayWords: s.todayWords,
        lastWrite: s.lastWrite,
        dirDone: s.dirDone,
        dirTotal: s.dirTotal,
        overdueForeshadows: s.overdue,
      }
    })
    return crossTodos(books)
  }, [projects, view])

  const list = useMemo(() => {
    const kw = q.trim().toLowerCase()
    const rows = (projects ?? []).filter((p) => {
      if (!kw) return true
      const hay = [p.title, p.pitch, p.topicLine ?? '', p.genreGroup, ...p.tags, ...p.subGenres].join(' ').toLowerCase()
      return hay.includes(kw)
    })
    const st = (p: Project) => view.map.get(p.id!) ?? blank()
    return [...rows].sort((a, b) => {
      if (sort === 'words') return st(b).words - st(a).words
      if (sort === 'progress') {
        const ra = a.targetWords ? st(a).words / a.targetWords : 0
        const rb = b.targetWords ? st(b).words / b.targetWords : 0
        return rb - ra
      }
      if (sort === 'created') return b.createdAt - a.createdAt
      return b.updatedAt - a.updatedAt
    })
  }, [projects, q, sort, view])

  /** 项目分组：在写 / 筹备 / 搁置，口径走 stats 纯函数 */
  const groupOf = (p: Project) => {
    const s = view.map.get(p.id!) ?? blank()
    return projectGroup({ hasContent: s.words > 0, lastWrite: s.lastWrite, verdict: p.verdict })
  }

  /** 已经占用的书名（trim 后比），用来挡重名——同名两本在看板和顶部切换器里分不出来 */
  const taken = new Set((projects ?? []).map((p) => p.title.trim()))
  const [dupAsk, setDupAsk] = useState('')

  const create = async (force = false) => {
    const name = title.trim().slice(0, 40)
    if (!name) return
    if (!force && taken.has(name)) {
      setDupAsk(name)
      return
    }
    setDupAsk('')
    const t = now()
    const project: Project = {
      title: name,
      genreGroup: '',
      subGenres: [],
      tags: [],
      pitch: '',
      channel: '',
      targetWords: Math.max(10000, Math.round(targetWords) || 600000),
      chapterWords: 2000,
      dailyWords: Math.max(0, Math.round(dailyWords) || 6000),
      stockWords: 0,
      startDate: new Date().toISOString().slice(0, 10),
      createdAt: t,
      updatedAt: t,
    }
    const id = (await db.projects.add(project)) as number
    setCurrentProject(id)
    setCreating(false)
    setTitle('')
    navigate('/setup')
  }

  const seed = async () => {
    setBusy(true)
    try {
      const id = await seedDemo()
      setCurrentProject(id)
      navigate('/chapters')
    } finally {
      setBusy(false)
    }
  }


  const openEdit = (p: Project) => {
    setEditId(p.id!)
    setForm({ title: p.title, targetWords: p.targetWords, dailyWords: p.dailyWords })
  }

  const saveEdit = async (p: Project) => {
    await db.projects.update(p.id!, {
      title: form.title.trim() || p.title,
      targetWords: Math.max(10000, Math.round(form.targetWords) || p.targetWords),
      dailyWords: Math.max(0, Math.round(form.dailyWords)),
      updatedAt: now(),
    })
    setEditId(null)
    toast('已保存')
  }

  const go = (p: Project, to: string) => {
    setCurrentProject(p.id!)
    navigate(to)
  }


  const hasProjects = !!projects?.length

  return (
    <div className="space-y-4">
      <PageHeader
        title="项目库"
        desc="一个项目 = 一本书。所有设定、大纲、细纲、正文都挂在项目下，互不串味。"
        actions={
          <>
            <Btn onClick={seed} disabled={busy}>
              {busy ? '载入中…' : '载入示例数据'}
            </Btn>
            <Btn variant="primary" onClick={() => setCreating(true)}>
              + 新建项目
            </Btn>
          </>
        }
      />

      {hasProjects && (
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 rounded-xl border border-line bg-surface px-4 py-3">
          <div className="text-xs text-ink-soft">
            <span className="text-base font-semibold text-ink">{projects.length}</span> 本
          </div>
          <div className="text-xs text-ink-soft">
            <span className="text-base font-semibold text-ink tabular-nums">{totalWords.toLocaleString()}</span> 字
          </div>
          <div className="text-xs text-ink-soft">
            <span className="text-base font-semibold text-ink tabular-nums">{totalDone}</span> 章定稿
          </div>
          <div className="text-xs text-ink-soft">
            <span className="text-base font-semibold text-ink tabular-nums">{totalMonth.toLocaleString()}</span> 字 · 本月
          </div>
        </div>
      )}


      {hasProjects && (
        <div className="rounded-xl border border-line bg-surface p-4">
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <span className="text-[13px] font-medium">今日红灯</span>
            <span className="text-[10px] text-ink-soft/85">跨书汇总：搁置、今日差字数、伏笔过回收章、方向未定完</span>
          </div>
          {todos.length === 0 ? (
            <p className="text-[11px] text-ink-soft">各书都没有红灯，继续写就行。</p>
          ) : (
            <ul className="space-y-1.5">
              {todos.map((t) => {
                const proj = (projects ?? []).find((p) => p.id === t.projectId)
                return (
                  <li
                    key={`${t.projectId}-${t.kind}`}
                    className="flex items-center gap-2 rounded-lg border border-line px-3 py-2"
                  >
                    <Badge tone={t.tone}>{t.tone === 'danger' ? '搁置' : '待办'}</Badge>
                    <button
                      className="min-w-0 flex-1 truncate text-left text-[12px] hover:text-brand"
                      onClick={() => proj && go(proj, t.route)}
                    >
                      <span className="font-medium">{t.title}</span>
                      <span className="text-ink-soft"> · {t.text}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}

      {hasProjects && (
        <div className="rounded-xl border border-line bg-surface p-4">
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <span className="text-[13px] font-medium">今日待写</span>
            <span className="text-[10px] text-ink-soft/85">按今日台账字数对日更目标；超过 3 天没动笔标红</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[10px] text-ink-soft/85">
                  <th className="py-1.5 pr-3 font-medium">书名</th>
                  <th className="py-1.5 pr-3 font-medium">今日已记</th>
                  <th className="py-1.5 pr-3 font-medium">日更目标</th>
                  <th className="py-1.5 font-medium">状态</th>
                </tr>
              </thead>
              <tbody>
                {(projects ?? []).map((p) => {
                  const s = view.map.get(p.id!) ?? blank()
                  const st = todayStatus({ dailyWords: p.dailyWords, todayWords: s.todayWords, lastWrite: s.lastWrite })
                  return (
                    <tr key={p.id} className="border-t border-line/60">
                      <td className="py-1.5 pr-3">
                        <button className="truncate hover:text-brand" onClick={() => go(p, '/manuscript')}>{p.title}</button>
                      </td>
                      <td className="py-1.5 pr-3 tabular-nums">{s.todayWords.toLocaleString()}</td>
                      <td className="py-1.5 pr-3 tabular-nums">{p.dailyWords > 0 ? p.dailyWords.toLocaleString() : '—'}</td>
                      <td className="py-1.5">
                        <Badge tone={st.tone}>{st.label}</Badge>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {(projects?.length ?? 0) > 1 && (
        <div className="rounded-xl border border-line bg-surface p-4">
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <span className="text-[13px] font-medium">排期一览</span>
            <span className="text-[10px] text-ink-soft/85">按当前日更测算每本的完本日与存稿风险；日更改了这里跟着变</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[10px] text-ink-soft/85">
                  <th className="py-1.5 pr-3 font-medium">书名</th>
                  <th className="py-1.5 pr-3 font-medium">进度</th>
                  <th className="py-1.5 pr-3 font-medium">日更</th>
                  <th className="py-1.5 pr-3 font-medium">预计完本</th>
                  <th className="py-1.5 font-medium">存稿风险</th>
                </tr>
              </thead>
              <tbody>
                {list.map((p) => {
                  const s = view.map.get(p.id!) ?? blank()
                  const cap = capacity({
                    targetWords: p.targetWords,
                    dailyWords: p.dailyWords,
                    written: s.words,
                    stockWords: p.stockWords ?? 0,
                    restDays: p.restDays ?? 0,
                    bufferDays: DEFAULT_OPS.bufferDays,
                  })
                  return (
                    <tr key={p.id} className="border-t border-line/60">
                      <td className="py-1.5 pr-3">{p.title}</td>
                      <td className="py-1.5 pr-3 tabular-nums">
                        {s.words.toLocaleString()} / {p.targetWords.toLocaleString()}
                      </td>
                      <td className="py-1.5 pr-3 tabular-nums">{p.dailyWords.toLocaleString()}</td>
                      <td className="py-1.5 pr-3">{cap ? cap.finishDate : '未设日更'}</td>
                      <td className="py-1.5">
                        {cap ? (
                          <Badge tone={cap.risk === 'ok' ? 'brand' : cap.risk === 'warn' ? 'warn' : 'danger'}>
                            {cap.risk === 'ok' ? '缓冲够' : cap.risk === 'warn' ? '缓冲紧' : '无存稿'}
                          </Badge>
                        ) : (
                          <Badge tone="neutral">—</Badge>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {creating && (
        <div className="rounded-xl border border-line bg-surface p-5">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="书名（可先随便写，后面在①选题再定）" required>
              <Input
                autoFocus
                value={title}
                maxLength={40}
                placeholder="例如：我在规则怪谈里当物业"
                onChange={(e) => {
                  setTitle(e.target.value)
                  setDupAsk('')
                }}
                onKeyDown={(e) => e.key === 'Enter' && void create()}
              />
            </Field>
            <Field label="目标字数" hint="决定进度条和「按字数约几章」">
              <Input
                type="number"
                step={10000}
                value={targetWords}
                onChange={(e) => setTargetWords(Number(e.target.value))}
              />
            </Field>
            <Field label="每天写多少字" hint="只用于产能测算，随时能改">
              <Input
                type="number"
                step={500}
                value={dailyWords}
                onChange={(e) => setDailyWords(Number(e.target.value))}
              />
            </Field>
          </div>
          {dupAsk && (
            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-900">
              已经有一本叫《{dupAsk}》了，两本同名在看板和顶部切换器里分不出来。
              <button className="ml-2 underline" onClick={() => void create(true)}>
                还是新建
              </button>
              <button className="ml-2 underline" onClick={() => setDupAsk('')}>
                改个名
              </button>
            </div>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <Btn variant="ghost" onClick={() => setCreating(false)}>
              取消
            </Btn>
            <Btn variant="primary" disabled={!title.trim()} onClick={() => void create()}>
              创建并进入选题
            </Btn>
          </div>
        </div>
      )}

      {!hasProjects ? (
        <div className="rounded-xl border border-line bg-surface p-6">
          <div className="text-sm font-semibold">还没有项目</div>
          <ol className="mt-3 space-y-2 text-xs leading-relaxed text-ink-soft">
            <li>1. 点右上角「+ 新建项目」，书名先随便写，后面在 ① 选题再定。</li>
            <li>2. 不确定每一步该填什么，就点「载入示例数据」看一遍完整的一本书，看完直接删掉。</li>
            <li>3. 建好就自动存到云端，换一台电脑用同一个账号登录，书还在。</li>
          </ol>
          <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-3">
            <Btn variant="primary" onClick={() => setCreating(true)}>
              + 新建第一本
            </Btn>

            <Btn variant="ghost" onClick={seed} disabled={busy}>
              载入示例数据
            </Btn>
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-ink-soft/85">
            书存在你的云端账号里：建好书就自动上传，换电脑登录同一个账号就能接着写。
          </p>
        </div>
      ) : (
        <>
          {(projects?.length ?? 0) > 1 && (
            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="搜书名、标签、卖点"
                className="w-full max-w-[240px] text-xs"
              />
              {/* 原生 select 被 controlBase 的 w-full 拉着走，只能外面套一层定宽 */}
              <div className="w-[128px] shrink-0">
                <Select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as SortKey)}
                  className="text-xs"
                >
                  <option value="updated">最近改动</option>
                  <option value="words">字数最多</option>
                  <option value="progress">进度最靠前</option>
                  <option value="created">最近开书</option>
                </Select>
              </div>
              <span className="text-[10px] text-ink-soft/85">
                {q.trim() ? `匹配 ${list.length} 本` : `共 ${list.length} 本`}
              </span>
              {q.trim() && (
                <button
                  onClick={() => setQ('')}
                  className="text-[10px] text-ink-soft underline decoration-line underline-offset-2 hover:text-ink"
                >
                  清掉搜索
                </button>
              )}
            </div>
          )}

          {list.length === 0 ? (
            <div className="rounded-xl border border-dashed border-line px-4 py-10 text-center text-xs text-ink-soft">
              没有匹配「{q.trim()}」的书。
            </div>
          ) : (
            <div className="space-y-5">
              {genres.length > 1 && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-line bg-surface px-4 py-3 text-[11px] text-ink-soft/85">
                  <span className="text-ink-soft/70">题材分布</span>
                  {genres.map((g) => (
                    <span key={g.label} className="flex items-center gap-1">
                      <span className="font-medium text-ink-soft">{g.label}</span>
                      <span className="tabular-nums">{g.count} 本</span>
                    </span>
                  ))}
                </div>
              )}
              {(['writing', 'prep', 'stalled'] as const).map((g) => {
                const rows = list.filter((p) => groupOf(p) === g)
                if (!rows.length) return null
                return (
                  <section key={g}>
                    <div className="mb-2 flex items-center gap-2 text-[11px] text-ink-soft/85">
                      <span className="font-medium text-ink">{GROUP_LABEL[g]}</span>
                      <span className="tabular-nums text-ink-soft/60">{rows.length} 本</span>
                      <span className="h-px flex-1 bg-line/70" />
                    </div>
                    <div className="grid gap-3 md:grid-cols-2">
                      {rows.map((p) => {
                const s = view.map.get(p.id!) ?? blank()
                const chs = view.byProject.get(p.id!) ?? []
                const stage = projectStage({
                  project: p,
                  chapters: chs,
                  settingFilled: s.settingFilled,
                  volumes: s.volumes,
                  dirDone: s.dirDone,
                  dirTotal: s.dirTotal,
                  opsDays: s.opsDays,
                })
                const pct = p.targetWords ? Math.min(100, (s.words / p.targetWords) * 100) : 0
                const cap = capacity({
                  targetWords: p.targetWords,
                  dailyWords: p.dailyWords,
                  written: s.words,
                  stockWords: p.stockWords ?? 0,
                  restDays: p.restDays ?? 0,
                  bufferDays: DEFAULT_OPS.bufferDays,
                })
                const isCurrent = currentProjectId === p.id
                const edit = editId === p.id

                return (
                  <article
                    key={p.id}
                    className={`relative overflow-hidden rounded-xl border bg-surface ${
                      isCurrent ? 'border-brand/40' : 'border-line'
                    }`}
                  >
                    <span aria-hidden className="absolute inset-y-0 left-0 w-[3px]" style={{ background: stripOf(p.id!) }} />

                    {edit ? (
                      <div className="space-y-3 p-4 pl-5">
                        <Field label="书名" required>
                          <Input
                            autoFocus
                            value={form.title}
                            onChange={(e) => setForm({ ...form, title: e.target.value })}
                            onKeyDown={(e) => e.key === 'Enter' && saveEdit(p)}
                          />
                        </Field>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <Field label="目标字数">
                            <Input
                              type="number"
                              step={10000}
                              value={form.targetWords}
                              onChange={(e) => setForm({ ...form, targetWords: Number(e.target.value) })}
                            />
                          </Field>
                          <Field label="每天写多少字">
                            <Input
                              type="number"
                              step={500}
                              value={form.dailyWords}
                              onChange={(e) => setForm({ ...form, dailyWords: Number(e.target.value) })}
                            />
                          </Field>
                        </div>
                        <div className="flex justify-end gap-2">
                          <Btn variant="ghost" onClick={() => setEditId(null)}>
                            取消
                          </Btn>
                          <Btn variant="primary" onClick={() => saveEdit(p)}>
                            保存
                          </Btn>
                        </div>
                      </div>
                    ) : (
                      <div className="p-4 pl-5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h3 className="truncate text-sm font-semibold">{p.title}</h3>
                              {isCurrent && <Badge tone="brand">正在写</Badge>}
                              <Badge>第 {stage.n} 步 · {stage.label}</Badge>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-ink-soft/85">
                              <span>{s.lastWrite ? `上次动笔 ${agoOf(s.lastWrite)}` : '还没动笔'}</span>
                              <span>·</span>
                              <span>改动 {agoOf(Math.max(s.lastEdit, p.updatedAt))}</span>
                            </div>
                          </div>
                          <div className="flex shrink-0 gap-1">
                            <Btn variant="ghost" className="px-2 py-1" onClick={() => openEdit(p)}>
                              编辑
                            </Btn>
                            <Btn
                              variant={confirmId === p.id ? 'danger' : 'ghost'}
                              className="w-[4.25rem] px-1.5 py-1"
                              onClick={async () => {
                                // 不弹原生 confirm：它会冻结整个渲染进程，键盘和自动化都点不到
                                if (confirmId !== p.id) {
                                  setConfirmId(p.id!)
                                  return
                                }
                                setConfirmId(null)
                                await deleteProject(p.id!)
                                if (useApp.getState().currentProjectId === p.id) setCurrentProject(null)
                                toast(`已删除《${p.title}》`)
                              }}
                            >
                              {confirmId === p.id ? '确认删除' : '删除'}
                            </Btn>
                          </div>
                        </div>

                        <div className="mt-2 flex flex-wrap items-center gap-1">
                          {p.genreGroup ? <Badge tone="brand">{p.genreGroup}</Badge> : <Badge tone="danger">未选题</Badge>}
                          {p.subGenres.map((x) => (
                            <Badge key={x}>{x}</Badge>
                          ))}
                          {p.channel && <Badge>{p.channel}</Badge>}
                          {s.volumes > 0 && <Badge tone="muted">{s.volumes} 卷</Badge>}
                        </div>

                        <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-ink-soft">
                          {p.pitch || '卖点还没写。到①选题把它压成一句话。'}
                        </p>

                        <div className="mt-3 space-y-1.5">
                          <div className="h-1 overflow-hidden rounded-full bg-line">
                            <div
                              className="bar-grow h-full min-w-[2px] rounded-full"
                              style={{ width: `${pct}%`, background: stripOf(p.id!) }}
                            />
                          </div>
                          <div className="flex flex-wrap justify-between gap-x-3 text-[10px] text-ink-soft/85">
                            <span className="tabular-nums">
                              {s.words.toLocaleString()} / {p.targetWords.toLocaleString()} 字 ·{' '}
                              {pct > 0 && pct < 1 ? pct.toFixed(2) : pct.toFixed(1)}%
                            </span>
                            <span>
                              细纲 {s.total} 章 · 定稿 {s.done} 章
                            </span>
                          </div>
                        </div>

                        {cap && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-ink-soft/85">
                            <span>预计完本 {cap.finishDate}</span>
                            <span>·</span>
                            <span>剩 {cap.calendarDays} 天</span>
                            <span>·</span>
                            <span>存稿 {cap.stockDays} 天</span>
                            <Badge tone={cap.risk === 'ok' ? 'brand' : cap.risk === 'warn' ? 'warn' : 'danger'}>
                              {cap.risk === 'ok' ? '缓冲够' : cap.risk === 'warn' ? '缓冲紧' : '无存稿'}
                            </Badge>
                          </div>
                        )}
                        <div className="mt-3 flex items-center gap-2 border-t border-line/70 pt-3">
                          <Btn variant="primary" className="flex-1" onClick={() => go(p, stage.to)}>
                            {stage.cta}
                          </Btn>
                          <Btn variant="ghost" onClick={() => go(p, '/overview')}>
                            总览
                          </Btn>
                        </div>
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          </section>
        )
      })}
    </div>
          )}
        </>
      )}
    </div>
  )
}
