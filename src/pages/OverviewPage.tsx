import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { isDone, statusLabel } from '../lib/chapterStatusValue'
import { chaptersOf, projectById } from '../db/queries'
import type { ChapterRow, CharacterRow, ForeshadowRow, Project } from '../db/types'
import { RequireProject } from '../components/RequireProject'
import { RelationGraph } from '../components/RelationGraph'
import { PageSkeleton, Badge, Btn, Card, EmptyHint, ProgressBar, ProgressRing, StatCard } from '../components/ui'
import { useApp } from '../store/app'
import { countWords, computeAlarms, DEFAULT_ALARMS } from '../lib/rules'
import { runChecks } from '../lib/checks'
import { capacity, opsStats, retentionStats, todayStr, fmtDate, weekCompare } from '../lib/ops'
import { getDirectionStatus } from '../lib/direction'
import { styleOfContent } from '../lib/textSignals'
import { getStageStatuses } from '../lib/stageStatus'
import { emptyBoard, normalizeBoard, topicGate } from '../lib/topicBoard'
import { pillarGate, pillarValues, pillarsOf } from '../lib/directionPillars'
import { settingStatus } from '../lib/settingStatus'
import { relationCoverage } from '../lib/relations'
import { chapterVolume, volumeLint } from '../lib/volumes'
import { outlineStatus } from '../lib/outlineStatus'
import { getSyncState, subscribeSync, type AutoSyncState } from '../lib/autosync'
import { wordsOf, wordsByProject, projectGroup, GROUP_LABEL, milestones, nextMilestone, type Milestone, type ProjectGroup } from '../lib/stats'
import { aiHealth } from '../lib/ai'
import { checkinGrid } from '../lib/checkin'
import { aiSuggestions } from '../lib/aiSuggest'
import { HIDEABLE_CARDS, isHidden, orderedKeys, toggleSection, isCollapsed } from '../lib/overviewPref'
import { SortableCards, type SortableItem } from '../components/SortableCards'
import { Popover } from '../components/Popover'

/**
 * 第22项：可折叠分区。首屏只展开「今天」，其余三区默认收起；
 * 折叠偏好由父级的 pref.collapsed 持久化，标题栏常驻、点击即展开。
 */
function FoldSection({
  title, hint, collapsed, onToggle, children,
}: {
  title: string
  hint?: string
  collapsed: boolean
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-line bg-surface/40">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={!collapsed}
        className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left transition-colors hover:bg-paper-deep/40"
      >
        <span className="flex items-baseline gap-2">
          <span className="text-body font-medium text-ink">{title}</span>
          {hint && <span className="text-small text-ink-soft/85">{hint}</span>}
        </span>
        <span aria-hidden className={`text-small text-ink-soft/85 transition-transform ${collapsed ? '' : 'rotate-90'}`}>›</span>
      </button>
      {!collapsed && <div className="space-y-3 border-t border-line/70 p-4">{children}</div>}
    </section>
  )
}

const DAY = 86400000
/** 打卡格子四档深浅：0 未记，1–4 由低到高 */
const CHECKIN_CELL = ['bg-line/40', 'bg-brand/25', 'bg-brand/45', 'bg-brand/70', 'bg-brand']

/** 封面首字兜底色板：与项目库卡片同一套，无封面图时按书的身份取一色 */
const STRIP = ['#0f6b62', '#b4791f', '#3f6b9c', '#8a5a86', '#a8562f']
const stripOf = (key: string | number) => {
  const s = String(key)
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 9973
  return STRIP[h % STRIP.length]
}

/** 「3 分钟前」比时间戳好读：总览上要的是「我还记得刚才在干嘛」 */
function agoOf(t: number): string {
  const m = Math.floor((Date.now() - t) / 60000)
  if (m < 1) return '刚刚'
  if (m < 60) return `${m} 分钟前`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h} 小时前`
  const d = Math.floor(h / 24)
  return d < 30 ? `${d} 天前` : `${Math.floor(d / 30)} 个月前`
}

/**
 * 总览：一本书的工作台。
 * 顺序按「作者每天真正会看的顺序」：这本书走到哪一步 → 总量 → 这周该写什么 →
 * 会被这些数字影响的东西（人物、伏笔、年表）→ 机器挑出来的毛病 → 排期与出入口。
 */
type BookRow = { project: Project; words: number; lastWrite: number; group: ProjectGroup }

/**
 * 全部作品面板：单本总览里的跨书一览，按「在写 / 筹备 / 搁置 / 完结」分组，
 * 点一本即切为当前书；只有一本时不占地方。分组口径与项目库同一套（lib/stats）。
 */
function AllBooksPanel({ currentId }: { currentId: number }) {
  const setCurrentProject = useApp((s) => s.setCurrentProject)
  const [open, setOpen] = useState(false)
  const rows = useLiveQuery(async (): Promise<BookRow[]> => {
    const [projects, chapters] = await Promise.all([db.projects.toArray(), db.chapters.toArray()])
    const alive = projects.filter((p) => !p.deletedAt)
    const words = wordsByProject(chapters)
    const lastWrite = new Map<number, number>()
    for (const c of chapters) {
      const w = c.writtenAt ?? 0
      if (w > (lastWrite.get(c.projectId) ?? 0)) lastWrite.set(c.projectId, w)
    }
    return alive.map((p) => {
      const pid = p.id!
      const w = words.get(pid) ?? 0
      const lw = lastWrite.get(pid) ?? 0
      return {
        project: p,
        words: w,
        lastWrite: lw,
        group: projectGroup({ hasContent: w > 0, lastWrite: lw, finished: p.finished }),
      }
    })
  })

  const groups = useMemo(() => {
    const out: Record<ProjectGroup, BookRow[]> = { writing: [], prep: [], stalled: [], done: [] }
    for (const r of rows ?? []) out[r.group].push(r)
    for (const g of Object.keys(out) as ProjectGroup[]) {
      out[g].sort(
        (a, b) =>
          Number(b.project.pinned ?? false) - Number(a.project.pinned ?? false) ||
          Math.max(b.lastWrite, b.project.createdAt) - Math.max(a.lastWrite, a.project.createdAt),
      )
    }
    return out
  }, [rows])

  const list = rows ?? []
  if (list.length <= 1) return null
  const totalWords = list.reduce((n, r) => n + r.words, 0)
  const countOf = (g: ProjectGroup) => groups[g].length
  const pick = (pid: number) => {
    if (pid !== currentId) setCurrentProject(pid)
    setOpen(false)
  }

  const ORDER = ['writing', 'prep', 'stalled', 'done'] as const
  return (
    <Card level="secondary" title="全部作品" desc="跨书一览：点一本即切到它的总览。">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 text-left text-small text-ink-soft hover:text-ink"
        aria-expanded={open}
      >
        <span className="font-medium text-ink">{list.length} 本</span>
        <span className="text-small">
          在写 {countOf('writing')} · 筹备 {countOf('prep')} · 搁置 {countOf('stalled')} · 完结 {countOf('done')}
        </span>
        <span className="ml-auto text-small tabular-nums text-ink-soft/85">累计 {totalWords.toLocaleString()} 字</span>
        <span aria-hidden className="text-ink-soft/70">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="mt-3 space-y-3">
          {ORDER.map((g) => {
            const items = groups[g]
            if (!items.length) return null
            return (
              <div key={g}>
                <div className="mb-1 text-small text-ink-soft/85">
                  {GROUP_LABEL[g]} · {items.length} 本
                </div>
                <div className="space-y-1.5">
                  {items.map(({ project: p, words, lastWrite }) => {
                    const active = p.id === currentId
                    const pct = p.targetWords ? Math.min(100, (words / p.targetWords) * 100) : 0
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => pick(p.id!)}
                        className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors ${active ? 'border-brand/40 bg-brand/5' : 'border-line/70 hover:border-brand/30'}`}
                      >
                        {p.cover ? (
                          <img src={p.cover} alt="" className="h-9 w-7 shrink-0 rounded object-cover ring-1 ring-line" />
                        ) : (
                          <span
                            aria-hidden
                            className="flex h-9 w-7 shrink-0 items-center justify-center rounded font-semibold text-white"
                            style={{ background: stripOf(p.id!) }}
                          >
                            {p.title.trim().slice(0, 1) || '?'}
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5">
                            <span className="truncate text-small font-medium">{p.title}</span>
                            {active && <Badge tone="brand">当前</Badge>}
                            {p.finished && <Badge tone="brand">完结</Badge>}
                          </span>
                          <span className="mt-0.5 block text-small text-ink-soft/85">
                            {lastWrite ? `上次动笔 ${agoOf(lastWrite)}` : '还没动笔'} · {words.toLocaleString()} 字
                            {p.targetWords ? ` / ${p.targetWords.toLocaleString()}` : ''}
                          </span>
                          {p.targetWords > 0 && (
                            <span className="mt-1 block h-1 overflow-hidden rounded-full bg-line/40">
                              <span className="block h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
                            </span>
                          )}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </Card>
  )
}

function OverviewInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  const globalAlarms = useApp((s) => s.alarms)
  const checksCfg = useApp((s) => s.checks)
  const opsCfg = useApp((s) => s.ops)
  const lastExportAt = useApp((s) => s.lastExportAt)
  const ai = useApp((s) => s.ai)
  const pref = useApp((s) => s.pref)
  const setPref = useApp((s) => s.setPref)
  const toggleCard = useApp((s) => s.toggleCard)
  const moveCard = useApp((s) => s.moveCard)
  const [sync, setSync] = useState<AutoSyncState>(() => getSyncState())
  useEffect(() => subscribeSync(setSync), [])
  const [todoOpen, setTodoOpen] = useState(false)

  const data = useLiveQuery(async () => {
    const [
      project,
      chapters,
      characters,
      relations,
      foreshadows,
      constraints,
      numericFacts,
      dismissed,
      direction,
      volumes,
      retention,
      opsDaily,
      timeline,
      worldDims,
      goldenFingers,
      terms,
      powerSystems,
      factions,
      snapshotCount,
      trashCount,
      lastLocalBackup,
      benchmarkCount,
      topicBoards,
    ] = await Promise.all([
      projectById(projectId),
      chaptersOf(projectId),
      db.characters.where('projectId').equals(projectId).toArray(),
      db.relations.where('projectId').equals(projectId).toArray(),
      db.foreshadows.where('projectId').equals(projectId).toArray(),
      db.constraints.where('projectId').equals(projectId).toArray(),
      db.numericFacts.where('projectId').equals(projectId).toArray(),
      db.dismissed.where('projectId').equals(projectId).toArray(),
      db.direction.get(projectId),
      db.volumes.where('projectId').equals(projectId).toArray(),
      db.retention.where('projectId').equals(projectId).toArray(),
      db.opsDaily.where('projectId').equals(projectId).toArray(),
      db.timeline.where('projectId').equals(projectId).toArray(),
      db.worldDims.where('projectId').equals(projectId).toArray(),
      db.goldenFingers.where('projectId').equals(projectId).toArray(),
      db.terms.where('projectId').equals(projectId).toArray(),
      db.powerSystems.get(projectId),
      db.factions.where('projectId').equals(projectId).toArray(),
      db.snapshots.where('projectId').equals(projectId).count(),
      db.trash.where('projectId').equals(projectId).count(),
      db.localBackups.orderBy('createdAt').reverse().first(),
      db.benchmarks.where('projectId').equals(projectId).count(),
      db.topicBoards.get(projectId),
    ])
    return {
      project,
      chapters,
      characters,
      relations,
      foreshadows,
      constraints,
      numericFacts,
      dismissed,
      direction,
      volumes,
      retention,
      opsDaily,
      timeline,
      worldDims,
      goldenFingers,
      terms,
      powerSystems,
      factions,
      snapshotCount,
      trashCount,
      lastLocalBackup,
      benchmarkCount,
      topicBoards,
    }
  }, [projectId, globalAlarms])

  /**
   * 一致性校验要扫全书正文（2000 章 ≈ 300ms）：先让页面出画面，
   * 再在下一个任务里算，算完只补「几条待确认」这一块。
   * 依赖 key 只取各表行数与已忽略条数：正文保存不触发重算，结构变了才在 5 秒后算一次。
   */
  const dataRef = useRef(data)
  dataRef.current = data
  const [issues, setIssues] = useState<ReturnType<typeof runChecks> | null>(null)
  // 只认「结构变化」：章节/人物/约束/数值表的行数、已忽略条数。
  // 正文怎么改都不进 key —— 否则每保存一次都要扫一遍全书（2000 章 ≈ 数百毫秒）。
  const checksKey = useMemo(() => {
    const d = data
    if (!d?.chapters) return ''
    // 纳入全书字数：正文增删改会改变字数，从而在防抖窗口后重算一次；纯改标点不改字数则不触发
    const words = d.chapters.reduce((n, c) => n + countWords(c.content), 0)
    return [
      d.chapters.length,
      d.characters.length,
      d.constraints.length,
      d.numericFacts.length,
      d.dismissed.length,
      // 五支柱怎么填也决定结果：只认值的长度和，改一个字就重算一次
      d.direction ? Object.values(pillarValues(d.direction, d.project)).map((v) => v.length).join(',') : '',
      words,
    ].join(':')
  }, [data])
  useEffect(() => {
    const d = dataRef.current
    if (!d?.project || !checksKey) return
    setIssues(null)
    // 进页面先让画面出来；结构真变了也压 5 秒再算，离开页面会清掉这个定时器
    const id = window.setTimeout(() => {
      setIssues(
        runChecks({
          chapters: [...d.chapters].sort((a, b) => a.index - b.index),
          characters: d.characters,
          constraints: d.constraints,
          numericFacts: d.numericFacts,
          tiers: d.powerSystems?.tiers ?? [],
          jumpRule: d.powerSystems?.jumpRule ?? '',
          pillars: d.direction ? pillarValues(d.direction, d.project) : undefined,
          config: checksCfg,
        }).filter((i) => !d.dismissed.some((x) => x.key === i.key)),
      )
    }, 5000)
    return () => window.clearTimeout(id)
  }, [checksKey, checksCfg])

  /** 定调落地：五支柱口径在正文里没兑现的条数（null = 还没算完） */
  const pillarIssueN = issues ? issues.filter((i) => i.type === 'pillar').length : null

  const view = useMemo(() => {
    if (!data || !data.project) return null
    const { project, chapters, characters, relations, foreshadows, volumes } = data
    const sorted = [...chapters].sort((a, b) => a.index - b.index)
    const written = wordsOf(sorted)
    const withText = sorted.filter((c) => countWords(c.content) > 0)
    const done = sorted.filter((c) => isDone(c.status))
    const planned = project.chapterWords ? Math.ceil(project.targetWords / project.chapterWords) : 0
    const cap = capacity({
      targetWords: project.targetWords,
      dailyWords: project.dailyWords,
      written,
      stockWords: project.stockWords,
      restDays: project.restDays ?? 0,
      bufferDays: opsCfg.bufferDays,
    })
    const ops = opsStats(data.opsDaily, project.dailyWords)
    const rt = retentionStats(data.retention, opsCfg.cliffPct)

    // 逾期基准是「当前写到的章号」，不是细纲排到的最大章号：细纲超前时不该把还没写到的伏笔提前判逾期
    const writtenMax = withText.length ? withText[withText.length - 1].index : 0
    const openForeshadows: ForeshadowRow[] = foreshadows
      .filter((f) => !f.resolved)
      .sort((a, b) => (a.planChapter ?? 9999) - (b.planChapter ?? 9999))
    const overdue = openForeshadows.filter((f) => f.planChapter != null && f.planChapter <= writtenMax)

    const nextChapter: ChapterRow | undefined =
      withText.length === sorted.length ? undefined : sorted.find((c) => countWords(c.content) === 0)

    const dirStatus = getDirectionStatus(data.direction, project, sorted, characters, styleOfContent(sorted))
    /** 立项体检：四环准入（分数 + 证据）与五支柱定调门槛——都属于「填满不等于成立」的判断 */
    const board = normalizeBoard(data.topicBoards ?? emptyBoard(projectId), projectId)
    const gate = topicGate(board, { benchmarkCount: data.benchmarkCount, pitchLen: (project.pitch ?? '').trim().length })
    const pillarList = pillarsOf(pillarValues(data.direction, project))
    const pillarG = pillarGate(pillarList)
    const corePillar = pillarList.find((x) => x.key === 'core')
    // 只有红线算「没做完」；黄线和样本提示只提醒，不卡步骤
    const dirBlocking = dirStatus.blocking
    const cov = relationCoverage(characters, relations)
    const tl = [...data.timeline].sort((a, b) => a.order - b.order || (a.when || '').localeCompare(b.when || ''))

    /** 判断某个登记过的人到底出没出场：逐章检索名字/别名，不拼全书正文副本，长书内存更稳 */
    const namesOf = (p: CharacterRow) => [p.name, ...(p.aliases ?? [])].filter(Boolean)
    const appears = (p: CharacterRow) => withText.some((c) => namesOf(p).some((n) => c.content.includes(n)))
    const missingChars = characters.filter((p) => p.name && !appears(p))

    /** 明显短于目标的章：连载里读者最容易在这里断 */
    const shortChaps = withText
      .filter((c) => (c.wordTarget || project.chapterWords) > 0 && countWords(c.content) < (c.wordTarget || project.chapterWords) * 0.6)
      .map((c) => ({ c, w: countWords(c.content) }))
      .sort((a, b) => a.w - b.w)
      .map((x) => x.c)

    /** 最近真正写过正文的章：改一句细纲不该让总览说「刚刚动笔」 */
    const stamped = withText.filter((c) => c.writtenAt)
    const lastWritten = stamped.length
      ? stamped.reduce((a, c) => ((c.writtenAt ?? 0) > (a.writtenAt ?? 0) ? c : a))
      : undefined

    /** 最近改动（含细纲、状态）：writtenAt 出现之前的老数据只能拿它兜底 */
    const lastEdited = sorted.length
      ? sorted.reduce((a, c) => (c.updatedAt > a.updatedAt ? c : a), sorted[0])
      : undefined

    /** 设定八栏：与设定页体检 / 侧栏 / NextStep 同一个纯函数，不再各自数一套 */
    const setting = settingStatus({
      world: data.worldDims,
      factions: data.factions,
      goldenFingers: data.goldenFingers,
      characters,
      tiers: data.powerSystems?.tiers ?? [],
      terms: data.terms,
      constraints: data.constraints,
      numerics: data.numericFacts,
    })
    const settingFilled = setting.score
    const settingGroups = setting.groups.map((g) => ({
      tab: g.label,
      n: g.n,
      done: g.done,
      total: g.total,
      filled: g.filled,
    }))

    // 红线口径与页面收口条同源：有矛盾时总览不得把大纲 / 细纲标成完成
    const outlineIssues = volumeLint(volumes, sorted, {
      targetWords: project.targetWords,
      chapterWords: project.chapterWords,
    })
    const chapterRed = computeAlarms(sorted, characters, {
      ...DEFAULT_ALARMS,
      ...globalAlarms,
      ...(project.alarms ?? {}),
    }).filter((a) => a.level === 'red').length
    const volumeRed = outlineIssues.filter((i) => i.level === 'red').length

    /** 九阶段状态统一走 stageStatus 纯函数（与侧栏圆点同一口径），这里只覆写大纲的动态佐证值 */
    const statuses = getStageStatuses({
      project,
      chapters: sorted,
      characterCount: characters.length,
      volumes,
      dirDone: dirStatus.completion.done,
      dirTotal: dirStatus.completion.total,
      dirBlocking: dirBlocking.length,
      chapterBlocking: chapterRed,
      volumeBlocking: volumeRed,
      opsDays: data.opsDaily.length,
      retentionCount: data.retention.length,
      foreshadowCount: foreshadows.length,
      settingFilled,
      // 选题这一步的完成口径加上市场准入：体检 8/8 但四环 40 分，总览不再标完成
      topicGate: gate,
    })
    const stageList = statuses.map((s) => {
      if (s.to !== '/outline') return s
      // 能算出下一章落在哪一卷，就说「第 N 卷」，比光说卷数有用
      const cur = nextChapter ? chapterVolume(volumes, nextChapter.index) : undefined
      return { ...s, val: cur ? `第 ${cur.index} 卷` : `${volumes.length} 卷` }
    })
    const stageDone = stageList.filter((s) => s.done).length
    const currentStage = stageList.find((s) => !s.done)

    /** 新项目三步起步：先卖点、再方向、后排前 10 章；每步可点直达，完成打勾 */
    const steps = [
      { key: 'setup', label: '写卖点', desc: '谁 + 困境 + 手段 + 回报', to: '/setup', done: !!(project.pitch || project.topicLine) },
      {
        key: 'direction',
        label: '定方向',
        desc: '视角、爽点、主线先定死',
        to: '/direction',
        done: dirStatus.done,
      },
      { key: 'chapters', label: '排前 10 章', desc: '先有细纲，正文才有地方落', to: '/chapters', done: sorted.length > 0 },
    ]
    const activeStep = steps.find((s) => !s.done)

    /** 近 14 天写作量：只读台账，没记的那天就是 0，不做补零以外的推测 */
    const byDate = new Map(data.opsDaily.map((r) => [r.date, r.words]))
    const days14: { date: string; label: string; words: number; h: number }[] = []
    const today = todayStr()
    // 按本地日期构造：直接 new Date('2026-12-06') 是 UTC 午夜，负时区会把整排柱子错一天
    const [ty, tm, td] = today.split('-').map(Number)
    const todayMs = new Date(ty, tm - 1, td).getTime()
    let maxWords = 1
    for (let i = 13; i >= 0; i--) {
      const date = fmtDate(new Date(todayMs - i * DAY))
      const words = byDate.get(date) ?? 0
      maxWords = Math.max(maxWords, words)
      days14.push({ date, label: date.slice(8), words, h: 0 })
    }
    for (const d of days14) d.h = d.words ? Math.max(8, Math.round((d.words / maxWords) * 100)) : 0
    // 本周 = 近 7 天（含今天），上周 = 前 7 天；上周无记录时不硬算涨幅
    const week = weekCompare(data.opsDaily, today)
    const weekThis = week.thisWeek
    const weekLast = week.lastWeek
    const weekGapPct = week.gapPct
    const checkin = checkinGrid(data.opsDaily, today)

    const health = {
      snapshots: data.snapshotCount,
      trash: data.trashCount,
      dismissed: data.dismissed.length,
      lastLocalBackup: data.lastLocalBackup?.createdAt ?? null,
    }

    // 下一步：把「现在最该补的那一件事」排在最前，最多三条
    const todos: { text: string; to: string; tone: 'warn' | 'brand' | 'neutral' }[] = []
    if (overdue.length) {
      todos.push({ text: `${overdue.length} 条伏笔已经过了回收章`, to: '/foreshadows', tone: 'warn' })
    }
    if (dirBlocking.length) {
      todos.push({ text: `方向有 ${dirBlocking.length} 处红线，先改再往下写`, to: '/direction', tone: 'warn' })
    } else if (dirStatus.warnings.length) {
      todos.push({
        text: `方向有 ${dirStatus.warnings.length} 处值得对照，不挡进度`,
        to: '/direction',
        tone: 'neutral',
      })
    }
    // 大纲缺口：与大纲页同一套口径（上面算好的 outlineIssues + outlineStatus），红灯优先，可直达 /outline
    const outline = outlineStatus(volumes, outlineIssues)
    if (outline.gaps.some((g) => g.key === 'no-volume')) {
      todos.push({ text: '还没分卷，先按目标字数把卷数定下来', to: '/outline', tone: 'neutral' })
    } else {
      if (outline.blocking > 0) {
        todos.push({ text: `大纲有 ${outline.blocking} 处章范围矛盾，先改再往下写`, to: '/outline', tone: 'warn' })
      }
      const missing: string[] = []
      if (outline.gaps.some((g) => g.key === 'four-thin')) missing.push('四件事')
      if (outline.gaps.some((g) => g.key === 'no-range')) missing.push('章范围')
      if (missing.length) {
        todos.push({ text: `有卷的${missing.join('、')}还没补齐`, to: '/outline', tone: 'neutral' })
      }
    }

    if (!sorted.length) {
      todos.push({ text: '还没有细纲，先排前 10 章', to: '/chapters', tone: 'neutral' })
    } else if (nextChapter) {
      todos.push({ text: `第 ${nextChapter.index} 章还没正文`, to: '/manuscript', tone: 'brand' })
    }
    if (shortChaps.length) {
      todos.push({
        text: `${shortChaps.length} 章明显短于目标（最短第 ${shortChaps[0].index} 章 ${countWords(shortChaps[0].content).toLocaleString()} 字）`,
        to: '/chapters',
        tone: 'neutral',
      })
    }
    if (characters.length && cov.linked < cov.total) {
      todos.push({ text: `${cov.total - cov.linked} 个人物还没连关系`, to: '/characters', tone: 'neutral' })
    }
    if (characters.length && missingChars.length) {
      todos.push({ text: `${missingChars.length} 个人物一次都没在正文出场`, to: '/characters', tone: 'neutral' })
    }
    if (!todos.length) todos.push({ text: '这一轮没什么红灯，继续写就行', to: '/manuscript', tone: 'neutral' })
    // 红灯优先：逾期/阻塞(warn) > 正文缺口(brand) > 连线/出场等优化(neutral)；不做钉住/暂缓，本轮只排顺序
    const SEV: Record<(typeof todos)[number]['tone'], number> = { warn: 0, brand: 1, neutral: 2 }
    todos.sort((a, b) => SEV[a.tone] - SEV[b.tone])

    return {
      project,
      sorted,
      written,
      withText,
      done,
      planned,
      cap,
      ops,
      rt,
      checkin,
      openForeshadows,
      overdue,
      nextChapter,
      lastEdited,
      lastWritten,
      dir: dirStatus.completion,
      dirDone: dirStatus.done,
      dirWarnCount: dirStatus.warnings.length,
      dirIssueCount: dirBlocking.length,
      cov,
      todos,
      todoMore: Math.max(0, todos.length - 4),
      volumes,
      timeline: tl,
      retentionCount: data.retention.length,
      days14,
      todayWords: byDate.get(today) ?? 0,
      today,
      settingGroups,
      settingFilled,
      stageList,
      stageDone,
      currentStage,
      gate,
      pillarG,
      corePillar,
      missingChars,
      shortChaps,
      steps,
      activeStep,
      weekThis,
      weekLast,
      weekGapPct,
      health,
    }
  }, [data, opsCfg])

  /** 校验结果晚于首屏落地：只补「修订」格和那条待办，不重算整页 */
  const stageList = useMemo(() => {
    if (!view) return []
    const has = view.withText.length > 0
    const val = issues == null ? '校验中…' : issues.length ? `${issues.length} 条` : has ? '干净' : '待写正文'
    return view.stageList.map((s) => (s.label === '修订' ? { ...s, done: has && issues?.length === 0, val } : s))
  }, [view, issues])
  const stageDone = stageList.filter((s) => s.done).length
  const currentStage = stageList.find((s) => !s.done)
  const todos = useMemo(() => {
    if (!view) return []
    if (!issues?.length) return view.todos
    const item = { text: `${issues.length} 条一致性待确认`, to: '/revision', tone: 'warn' as const }
    const kept = view.todos.filter((t) => t.text !== '这一轮没什么红灯，继续写就行')
    const at = kept.length && kept[0].to === '/foreshadows' ? 1 : 0
    return [...kept.slice(0, at), item, ...kept.slice(at)]
  }, [view, issues])

  if (!view) return <PageSkeleton stats={4} main="h-56" rows={2} />
  const { project } = view
  const rt = view.rt
  const checkin = view.checkin
  const ringPct = view.sorted.length ? (view.withText.length / view.sorted.length) * 100 : 0
  const mList = milestones({
    words: view.written,
    chapters: view.withText.length,
    targetWords: project.targetWords,
    streak: view.ops.streak,
  })
  const reachedMilestones = mList.filter((m) => m.reached)
  const nextMilestoneItem = nextMilestone(mList)
  const gapText = (m: Milestone) => {
    const cur =
      m.kind === 'chapters' ? view.withText.length : m.kind === 'streak' ? view.ops.streak : view.written
    const diff = Math.max(0, m.target - cur)
    if (m.kind === 'chapters') return `还差 ${diff} 章`
    if (m.kind === 'streak') return `还差 ${diff} 天`
    return `还差 ${diff.toLocaleString()} 字`
  }
  const aiHealthState = aiHealth(ai)
  const aiSuggestionList = aiSuggestions({
    dirDone: view.dirDone,
    dirIssueCount: view.dirIssueCount + view.dirWarnCount,
    hasText: view.withText.length > 0,
    chapterCount: view.sorted.length,
    outlineStarted: view.volumes.length > 0,
  })
  const aiStatusTone: 'brand' | 'warn' | 'neutral' = aiHealthState.ok ? 'brand' : ai.enabled ? 'warn' : 'neutral'
  const aiStatusText = aiHealthState.ok ? '已开启' : ai.enabled ? '已开启但没配全' : '已关闭'
  const syncText =
    sync.phase === 'off'
      ? '未登录，稿子只在本机'
      : sync.phase === 'syncing'
      ? '正在存到云端…'
      : sync.phase === 'offline'
        ? '离线，改动先攒着'
        : sync.error
          ? `云端同步失败：${sync.error}；改动仍在本机，没丢`
          : sync.truncated > 0
            ? `还有 ${sync.truncated} 本没拉完，点一次「立即对齐云端」继续`
            : sync.merges.length > 0 || sync.blocked > 0
              ? `${sync.merges.length > 0 ? `${sync.merges.length} 处改动被云端新版本覆盖` : ''}${sync.merges.length > 0 && sync.blocked > 0 ? '；' : ''}${sync.blocked > 0 ? `${sync.blocked} 条旧稿作废` : ''}，原稿已留档`
              : sync.at
              ? `已存到云端 · ${agoOf(sync.at)}`
              : '书都在云端，改完自动存'
  const syncTone =
    sync.phase === 'offline' || sync.error || sync.truncated > 0 || sync.merges.length > 0 || sync.blocked > 0 ? 'text-warn-ink-soft' : sync.phase === 'syncing' ? 'text-brand' : 'text-ink-soft'
  const continueIndex = view.nextChapter?.index ?? view.lastWritten?.index ?? view.lastEdited?.index

  // 数据健康：备份 / 同步 / 快照 / 忽略项 / 回收站集中一处，只有 warn 才需要动手
  const syncWarn = sync.phase === 'offline' || !!sync.error || sync.truncated > 0 || sync.merges.length > 0 || sync.blocked > 0
  const exportDays = lastExportAt ? Math.floor((Date.now() - lastExportAt) / DAY) : null
  type HealthTone = 'brand' | 'warn' | 'neutral'
  const healthItems: { label: string; value: string; tone: HealthTone; sub?: string }[] = [
    {
      label: '云端同步',
      value: syncText,
      tone: syncWarn ? 'warn' : sync.phase === 'syncing' ? 'brand' : 'neutral',
    },
    {
      label: '本机快照',
      value: `${view.health.snapshots} 份`,
      tone: 'neutral',
      sub: view.health.lastLocalBackup ? `自动备份 ${agoOf(view.health.lastLocalBackup)}` : '无每日自动备份',
    },
    { label: '已忽略校验', value: `${view.health.dismissed} 条`, tone: 'neutral' },
    { label: '回收站', value: `${view.health.trash} 条`, tone: 'neutral' },
    {
      label: '整库导出',
      value: lastExportAt ? `上次导出 ${agoOf(lastExportAt)}` : '还没整库导出',
      tone: lastExportAt
        ? (exportDays ?? 0) >= 7
          ? 'warn'
          : 'brand'
        : Date.now() - project.createdAt >= 7 * DAY
          ? 'warn'
          : 'neutral',
    },
  ]
  const healthDot: Record<HealthTone, string> = { brand: 'bg-brand', warn: 'bg-warn-dot', neutral: 'bg-ink-soft/40' }

  // 可拖拽排序的整行卡片；双栏卡（人物/伏笔/设定/最近/修订/排期）保持原配对布局，不进排序区
  const cards: SortableItem[] = [
    {
      key: 'milestones',
      span: 'lg:col-span-12',
      node: (
        <Card title="写作里程碑" desc="按累计字数、完本章节与连续更新天数累计；达成的里程碑会留在这里作为记录。">
          {reachedMilestones.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {reachedMilestones.map((m) => (
                <span
                  key={m.key}
                  className="inline-flex items-center rounded-full border border-brand/30 bg-brand/10 px-2.5 py-1 text-small font-medium text-brand"
                >
                  {m.label}
                </span>
              ))}
            </div>
          ) : (
            <Link to="/manuscript" className="block text-small text-ink-soft underline decoration-brand/30 hover:text-ink">
              还没有达成的里程碑，从今天的第一段正文开始积累。→
            </Link>
          )}
          {nextMilestoneItem ? (
            <div className="mt-4">
              <div className="mb-1 flex items-center justify-between text-small">
                <span className="font-medium">下一个：{nextMilestoneItem.label}</span>
                <span className="text-ink-soft">{gapText(nextMilestoneItem)}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-line">
                <div
                  className="bar-grow h-full min-w-[2px] rounded-full bg-brand"
                  style={{ width: `${Math.min(100, nextMilestoneItem.progress * 100)}%` }}
                  role="img"
                  aria-label={`${nextMilestoneItem.label}进度 ${Math.round(nextMilestoneItem.progress * 100)}%`}
                />
              </div>
            </div>
          ) : (
            <p className="mt-2 text-small font-medium text-brand">已达成当前全部里程碑，继续保持。</p>
          )}
        </Card>
      ),
    },
    {
      key: 'checkin',
      span: 'lg:col-span-12',
      node: (
        <Card title="打卡日历" desc="最近 12 周每天记了多少字；格子越深，当天写得越多。">
          {checkin.activeDays === 0 ? (
            <EmptyHint>还没有记字记录；在正文或运营台账记下第一天的字数后，这里出打卡热度。</EmptyHint>
          ) : (
            <>
              <div
                className="flex gap-[3px] overflow-x-auto pb-1"
                role="group"
                tabIndex={0}
                aria-label={`最近 12 周打卡：活跃 ${checkin.activeDays} 天，最长连更 ${checkin.bestStreak} 天`}
              >
                {Array.from({ length: Math.ceil(checkin.days.length / 7) }, (_, w) => (
                  <div key={w} className="flex flex-col gap-[3px]">
                    {checkin.days.slice(w * 7, w * 7 + 7).map((d) =>
                      d.filled ? (
                        <Link
                          key={d.date}
                          to={`/ops?date=${d.date}`}
                          title={`${d.date} · ${d.words.toLocaleString()} 字 · 点去台账`}
                          className={`h-3 w-3 rounded-[3px] transition-shadow hover:ring-1 hover:ring-brand ${CHECKIN_CELL[d.level]}`}
                        />
                      ) : (
                        <span
                          key={d.date}
                          title={`${d.date} · 没记字`}
                          className={`h-3 w-3 rounded-[3px] ${CHECKIN_CELL[d.level]}`}
                        />
                      ),
                    )}
                  </div>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-small text-ink-soft">
                <span>活跃 {checkin.activeDays} 天</span>
                <span>最长连更 {checkin.bestStreak} 天</span>
                <span>当前连更 {view.ops.streak} 天</span>
                <span className="ml-auto flex items-center gap-1">
                  少
                  {CHECKIN_CELL.slice(1).map((c, i) => (
                    <span key={i} className={`h-2.5 w-2.5 rounded-[2px] ${c}`} />
                  ))}
                  多
                </span>
              </div>
            </>
          )}
        </Card>
      ),
    },
    {
      key: 'ai',
      span: 'lg:col-span-12',
      node: (
        <Card
          title="AI 辅助"
          desc="按当前书的阶段给出可以让 AI 打下手的位置；AI 只在对应页出候选，采纳才进字段。"
          actions={<Badge tone={aiStatusTone}>{aiStatusText}</Badge>}
        >
          {ai.enabled && (
            <ul className="space-y-2">
              {aiSuggestionList.map((s) => (
                <li
                  key={s.kind}
                  className="flex items-start gap-2 rounded-lg border border-line bg-surface px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-small font-medium">{s.label}</div>
                    <div className="mt-0.5 text-small leading-relaxed text-ink-soft">{s.desc}</div>
                  </div>
                  <Link to={s.route} className="shrink-0 self-center text-small text-brand underline decoration-brand/30">
                    去处理 →
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-small leading-relaxed text-ink-soft/85">
            {aiHealthState.ok ? (
              <span>候选由模型生成，参考着改；判断和动笔始终是你。</span>
            ) : (
              <>
                <span>AI 辅助未开启，</span>
                <Link to="/settings?tab=ai" className="text-brand underline decoration-brand/30">
                  去配置 →
                </Link>
              </>
            )}
          </div>
        </Card>
      ),
    },
    {
      key: 'timeline',
      span: 'lg:col-span-12',
      node: (
        <Card
          level="secondary"
          title="架空年表"
          desc="按发生顺序排的历史节点。每条的重点是最后那栏「波及到现在什么」。"
          actions={
            <Link to="/timeline">
              <Btn className="px-2.5 py-1 text-small">打开年表</Btn>
            </Link>
          }
        >
          {view.timeline.length === 0 ? (
            <EmptyHint>还没有历史节点。二十年前那场变故、上一任管事怎么死的，都该在这里有日子。</EmptyHint>
          ) : (
            <div className="relative">
              {view.timeline.length > 3 && (
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-y-0 right-0 z-10 w-10 bg-gradient-to-l from-surface to-transparent"
                />
              )}
              <ol className="flex gap-2.5 overflow-x-auto pb-1 thin-scroll">
                {view.timeline.slice(0, 8).map((t) => (
                  <li
                    key={t.id}
                    className="min-w-[176px] max-w-[248px] flex-1 rounded-xl border border-line/80 bg-paper/70 px-3 py-2"
                  >
                    <div className="text-small tabular-nums text-ink-soft/85">{t.when || `第 ${t.order} 条`}</div>
                    <div className="mt-0.5 truncate text-body font-medium">{t.name || '未命名'}</div>
                    <p className="mt-1 line-clamp-2 text-small leading-relaxed text-ink-soft">
                      {t.effect || t.detail || '还没写波及到现在什么'}
                    </p>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </Card>
      ),
    },
    {
      key: 'health',
      span: 'lg:col-span-12',
      node: (
        <Card level="secondary" title="数据健康" desc="这本书现在安不安全、兜底还差什么，集中看一处；中性项只是状态，不必处理。">
          <dl className="grid gap-2.5 grid-cols-3 lg:grid-cols-5">
            {healthItems.map((it) => (
              <div key={it.label} className="rounded-lg border border-line/70 bg-paper/40 px-2.5 py-2">
                <dt className="flex items-center gap-1.5 text-small text-ink-soft/85">
                  <span className={`h-1.5 w-1.5 rounded-full ${healthDot[it.tone]}`} aria-hidden />
                  {it.label}
                </dt>
                <dd className="mt-1 truncate text-small font-medium text-ink" title={it.value}>
                  {it.value}
                </dd>
                {it.sub && <dd className="mt-0.5 text-small text-ink-soft/85">{it.sub}</dd>}
              </div>
            ))}
          </dl>
        </Card>
      ),
    },
    {
      key: 'audience',
      span: 'lg:col-span-12',
      node: (
        <Card
          level="secondary"
          title="连载表现"
          desc="追读、完读率、断崖与收藏收入的概览；完整曲线和台账在运营页。"
          actions={
            <Link to="/ops">
              <Btn className="px-2.5 py-1 text-small">打开运营页</Btn>
            </Link>
          }
        >
          {rt.count === 0 && view.ops.days === 0 ? (
            <EmptyHint>还没有追读或台账数据；录入后这里出读者侧概览。</EmptyHint>
          ) : (
            <>
            <div className="grid grid-cols-5 gap-3">
              <StatCard
                label="追读章节"
                value={rt.count}
                unit="章"
                hint={`全书 ${view.sorted.length} 章`}
                tone={rt.count >= 3 ? 'brand' : 'neutral'}
              />
              <StatCard
                label="完读率"
                value={rt.readThrough === null ? '—' : `${(rt.readThrough * 100).toFixed(1)}%`}
                hint={rt.readThrough === null ? '至少两章追读' : '末章 / 首章'}
                tone={rt.readThrough !== null && rt.readThrough < 0.5 ? 'danger' : 'brand'}
              />
              <StatCard
                label="断崖章"
                value={rt.cliffs.length}
                unit="章"
                hint={`单章跌幅 ≥ ${opsCfg.cliffPct}%`}
                tone={rt.cliffs.length ? 'danger' : 'neutral'}
              />
              <StatCard
                label="近 7 日均追读"
                value={Math.round(view.ops.last7AvgReads).toLocaleString()}
                unit="人"
                tone="brand"
              />
              <StatCard
                label="累计收藏 / 收入"
                value={view.ops.totalFavorites.toLocaleString()}
                unit="收藏"
                hint={`收入 ${view.ops.totalIncome.toFixed(2)} 元`}
                tone="neutral"
              />
            </div>
            {rt.points.length >= 2 &&
              (() => {
                const W = 300
                const H = 56
                const pad = 4
                const reads = rt.points.map((p) => p.reads)
                const max = Math.max(...reads, 1)
                const min = Math.min(...reads, 0)
                const span = max - min || 1
                const step = (W - pad * 2) / (rt.points.length - 1)
                const pts = rt.points.map((p, i) => {
                  const x = pad + i * step
                  const y = H - pad - ((p.reads - min) / span) * (H - pad * 2)
                  return [x, y] as const
                })
                const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
                return (
                  <div className="mt-3">
                    <div className="mb-1 flex items-center justify-between text-small text-ink-soft/85">
                      <span>追读曲线（近 {rt.points.length} 章）</span>
                      <span>
                        首 {rt.first.toLocaleString()} → 末 {rt.last.toLocaleString()}
                      </span>
                    </div>
                    <svg
                      viewBox={`0 0 ${W} ${H}`}
                      className="w-full"
                      style={{ aspectRatio: `${W} / ${H}`, maxHeight: '5rem' }}
                      role="img"
                      aria-label="追读人数折线，红点为断崖章"
                    >
                      <polyline points={line} fill="none" stroke="#0f6b62" strokeWidth="1.5" strokeLinejoin="round" />
                      {rt.points.map((p, i) =>
                        p.cliff ? <circle key={i} cx={pts[i][0]} cy={pts[i][1]} r="2.5" fill="#dc2626" /> : null,
                      )}
                    </svg>
                  </div>
                )
              })()}
            </>
          )}
        </Card>
      ),
    },
  ]
  const visibleCards = orderedKeys(HIDEABLE_CARDS, pref.order)
    .filter((k) => !isHidden(pref.hidden, k))
    .map((k) => cards.find((c) => c.key === k))
    .filter((c): c is SortableItem => Boolean(c))

  return (
    <div className={pref.density === 'compact' ? 'space-y-3 overview--compact' : 'space-y-4'}>
      {/* 主视觉：书名 + 一条能直接开写的入口 + 备份状态 */}
      <section className="hero-paper card-primary relative overflow-hidden px-6 py-5">
        {/* 右侧竖排书名 + 一枚朱印：书名是内容，印章是「这本已归档」的意思，都不是纯装饰 */}
        <div aria-hidden className="pointer-events-none absolute right-6 top-5 block">
          <span className="stamp h-12 w-12 rotate-[-2deg] font-serif text-h3 leading-none">
            <span className="[writing-mode:vertical-rl] tracking-[0.08em]">
              {(project.title || '未名').slice(0, 2)}
            </span>
          </span>
        </div>

        <div className="relative flex gap-4 min-w-0 pr-28">
          {project.cover ? (
            <img
              src={project.cover}
              alt={`${project.title || '作品'} 封面`}
              className="h-20 w-14 shrink-0 rounded-lg object-cover ring-1 ring-line"
            />
          ) : (
            <span
              aria-hidden
              className="flex h-20 w-14 shrink-0 items-center justify-center rounded-lg font-serif text-2xl font-semibold text-white"
              style={{ background: stripOf(project.id ?? (project.title || '?')) }}
            >
              {(project.title || '?').trim().slice(0, 1)}
            </span>
          )}
          <div className="min-w-0 flex-1">
          <div className="text-micro tracking-[0.2em] text-ink-soft">创作工作台</div>
          <h1 className="letterpress mt-1.5 font-serif text-display leading-[1.14] tracking-tight text-ink">
            {project.title || '未命名作品'}
          </h1>
          <p className="mt-2 max-w-2xl text-small leading-relaxed text-ink-soft">
            {project.pitch || project.topicLine || '还没写卖点。① 选题里那句「谁 + 困境 + 手段 + 回报」值得先写出来。'}
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {[project.genreGroup, ...(project.subGenres ?? []), project.channel, ...(project.tags ?? [])].filter(Boolean).map((t) => (
              <span
                key={t}
                className="chip"
              >
                {t}
              </span>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {continueIndex != null ? (
              <Link
                to={`/manuscript?index=${continueIndex}`}
                className="btn-solid rounded-[6px] px-3 py-1.5 text-small font-medium text-surface"
              >
                {view.nextChapter ? `去写第 ${continueIndex} 章` : `回到第 ${continueIndex} 章`} →
              </Link>
            ) : (
              <Link
                to="/chapters"
                className="btn-solid rounded-[6px] px-3 py-1.5 text-small font-medium text-surface"
              >
                先排细纲 →
              </Link>
            )}
            <span className="text-micro tabular-nums text-ink-soft/85">
              {view.lastWritten
                ? `上次动笔：第 ${view.lastWritten.index} 章 · ${agoOf(view.lastWritten.writtenAt!)}`
                : view.lastEdited
                  ? `上次改动：第 ${view.lastEdited.index} 章 · ${agoOf(view.lastEdited.updatedAt)}`
                  : '还没写过正文'}
            </span>
          </div>
          </div>
        </div>

        {/* 云端是唯一存档：状态必须一直在眼前，但只是句小字 */}
        <div className="relative mt-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-line/80 pt-3 text-micro text-ink-soft">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="flex items-center gap-1.5 tabular-nums">
              今天
              <span className="font-medium text-ink">{view.todayWords.toLocaleString()}</span>
              / {project.dailyWords.toLocaleString()} 字
              <ProgressBar value={view.todayWords} max={project.dailyWords} tone="accent" className="w-14" />
              {view.todayWords === 0 && <span className="text-ink-soft/85">还没记</span>}
              {project.dailyWords > 0 && view.todayWords >= project.dailyWords && (
                <Badge tone="accent">今日达标</Badge>
              )}
              <Link to="/ops" className="shrink-0 text-brand underline decoration-brand/30 hover:decoration-brand">
                记一笔
              </Link>
            </span>
            <span className="tabular-nums">
              细纲 {view.sorted.length} 章 · {project.chapterWords ? `按字数约 ${view.planned} 章` : '未设章均字数'} · {view.volumes.length} 卷
            </span>
          </div>
          {/* 云端状态安静地挂在这里：作者不需要知道同步是个动作，只需要知道字没丢 */}
          <span className={`rounded-[6px] px-1.5 py-0.5 ${syncTone}`} title="改完自动上传；换电脑登录同一个账号就拉回来">
            {syncText}
          </span>
        </div>
      </section>

      {/* 跨书一览：多于一本时出现，点书切换当前 */}
      <AllBooksPanel currentId={projectId} />

      {/* 首页定制：密度切换 + 非核心卡片显隐，偏好持久化在 store */}
      <div className="flex flex-wrap items-center gap-2 text-small">
        <div className="flex items-center gap-1 rounded-lg border border-line bg-surface p-0.5">
          <button
            type="button"
            onClick={() => setPref({ density: 'comfortable' })}
            className={`rounded-md px-2 py-1 transition-colors ${
              pref.density === 'comfortable' ? 'bg-paper-deep/60 font-medium text-ink' : 'text-ink-soft/85 hover:text-ink'
            }`}
          >
            舒适
          </button>
          <button
            type="button"
            onClick={() => setPref({ density: 'compact' })}
            className={`rounded-md px-2 py-1 transition-colors ${
              pref.density === 'compact' ? 'bg-paper-deep/60 font-medium text-ink' : 'text-ink-soft/85 hover:text-ink'
            }`}
          >
            紧凑
          </button>
        </div>
        <Popover
          align="left"
          panelRole="menu"
          label="选择显示的卡片"
          panelClassName="w-[200px] p-1.5"
          trigger={({ open, toggle }) => (
            <button
              type="button"
              onClick={toggle}
              aria-haspopup="menu"
              aria-expanded={open}
              className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-ink-soft transition-colors hover:text-ink"
            >
              显示卡片
            </button>
          )}
        >
          {() => (
            <div className="space-y-0.5">
              {HIDEABLE_CARDS.map((c) => {
                const off = isHidden(pref.hidden, c.key)
                return (
                  <button
                    key={c.key}
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={!off}
                    onClick={() => toggleCard(c.key)}
                    className="menu-item flex w-full items-center gap-2 px-2 py-1.5 text-left"
                  >
                    <span
                      className={`grid h-3.5 w-3.5 place-items-center rounded border ${
                        off ? 'border-line text-transparent' : 'border-brand bg-brand text-surface'
                      }`}
                      aria-hidden
                    >
                      ✓
                    </span>
                    <span className="flex-1">{c.title}</span>
                  </button>
                )
              })}
            </div>
          )}
        </Popover>
      </div>

      {/* 第22项：四区折叠。写作区常驻展开（首屏能直接回答「今天做什么」），结构/运营区默认收起 */}
      <FoldSection
        title="写作"
        hint="起步 · 流水线 · 进度"
        collapsed={isCollapsed(pref.collapsed, 'writing')}
        onToggle={() => setPref({ collapsed: toggleSection(pref.collapsed, 'writing') })}
      >
      {/* 新项目起步：三步可行动指引，三步都完成后就不再占首屏 */}
      {view.activeStep && (
        <Card level="secondary" title="起步三步" desc="先把开头定下来，再往细纲和正文走；点哪一步就进哪一页。">
          <ol className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {view.steps.map((s, i) => {
              const active = view.activeStep?.key === s.key
              return (
                <li key={s.key} className="flex items-center gap-2">
                  <Link
                    to={s.to}
                    aria-current={active ? 'step' : undefined}
                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 transition-colors ${
                      s.done
                        ? 'border-brand/25 bg-brand/[0.05] text-ink'
                        : active
                          ? 'border-brand/45 bg-surface ring-1 ring-brand/20 text-ink'
                          : 'border-line/70 bg-paper/40 text-ink-soft/85 hover:border-ink-soft/40'
                    }`}
                  >
                    <span
                      className={`grid h-4 w-4 shrink-0 place-items-center rounded-full text-small ${
                        s.done ? 'bg-brand text-surface' : active ? 'bg-brand/15 text-brand' : 'bg-line text-ink-soft/80'
                      }`}
                      aria-hidden
                    >
                      {s.done ? '✓' : i + 1}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-small font-medium">{s.label}</span>
                      <span className="block text-small text-ink-soft/85">{s.desc}</span>
                    </span>
                  </Link>
                  {i < view.steps.length - 1 && <span aria-hidden className="text-ink-soft/50">→</span>}
                </li>
              )
            })}
          </ol>
        </Card>
      )}

      {/* 写作流水线：总览先说清「这本书走到哪一步了」（市场验证为可选调研，不计入必经序列） */}
      {!isHidden(pref.hidden, 'pipeline') && (
      <Card
        title="写作流水线"
        desc="机器只记录，判断留给你。点哪一步就进哪一页。"
        actions={
          <span className="text-small tabular-nums text-ink-soft">
            已完成 {stageDone}/{stageList.length}
            {currentStage && ` · 下一步 ${currentStage.n}`}
          </span>
        }
      >
        <ol className="flex flex-wrap gap-2">
          {stageList.map((s) => {
            const active = currentStage?.to === s.to
            return (
              <li key={s.to} className="min-w-0 grow basis-[104px]">
                <Link
                  to={s.to}
                  aria-current={active ? 'step' : undefined}
                  className={`flex h-full flex-col justify-between gap-1 rounded-xl border px-2.5 py-2 transition-[color,background-color,border-color,box-shadow] ${
                    active
                      ? 'border-brand bg-surface ring-1 ring-brand/25'
                      : s.done
                        ? 'border-brand/25 bg-brand/[0.055] hover:border-brand/45'
                        : 'border-line/70 bg-paper/40 hover:border-ink-soft/35'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className={`text-small ${s.done ? 'text-brand' : 'text-ink-soft/85'}`}>{s.n}</span>
                    <span aria-hidden className={`text-small ${s.done ? 'text-brand' : active ? 'text-brand/70' : 'text-ink-soft/85'}`}>
                      {s.done ? '✓' : active ? '●' : '○'}
                    </span>
                  </div>
                  <div className={`text-small font-medium ${s.done || active ? 'text-ink' : 'text-ink-soft/85'}`}>
                    {s.label}
                  </div>
                  <div className="truncate text-small tabular-nums text-ink-soft/85">{s.val}</div>
                </Link>
              </li>
            )
          })}
        </ol>
      </Card>
      )}

      {/* 立项体检：填满只是入场券。四环分数＋证据、五支柱是否成调，才算这一步真的立住了 */}
      {view && (
        <Card
          title="立项体检"
          desc="选题看四环分数与证据，方向看五支柱是否成调。这两项决定 ① 和 ② 在流水线上能不能标完成。"
          actions={
            <span className="text-small tabular-nums text-ink-soft">
              {view.gate.counts.score}/100 · 五支柱 {view.pillarG.pct}%
            </span>
          }
        >
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <Link
              to="/setup#sec-market"
              data-testid="ov-topic-score"
              className="min-w-0 rounded-xl border border-line/70 bg-paper/40 px-3 py-2.5 transition-colors hover:border-brand/45"
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-small text-ink-soft">四环总分</span>
                <Badge tone={view.gate.ok ? 'brand' : 'muted'}>{view.gate.ok ? '已准入' : '未准入'}</Badge>
              </div>
              <div className="mt-1 text-lg font-semibold tabular-nums text-ink">
                {view.gate.counts.score}
                <span className="ml-0.5 text-small font-normal text-ink-soft">/100</span>
              </div>
              <div className="mt-0.5 text-small text-ink-soft">
                门槛 80 · 扫榜 {view.gate.counts.scans} 条 · 对标 {view.gate.counts.benchmarks} 本
              </div>
            </Link>

            <Link
              to="/setup#sec-market"
              data-testid="ov-topic-evidence"
              className="min-w-0 rounded-xl border border-line/70 bg-paper/40 px-3 py-2.5 transition-colors hover:border-brand/45"
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-small text-ink-soft">准入证据</span>
                <span className="text-small tabular-nums text-ink-soft">{view.gate.done}/{view.gate.total}</span>
              </div>
              <div className="mt-1 text-lg font-semibold tabular-nums text-ink">
                {view.gate.done}
                <span className="ml-0.5 text-small font-normal text-ink-soft">/5 项</span>
              </div>
              <div className="mt-0.5 truncate text-small text-ink-soft">
                {view.gate.ok
                  ? '分数、扫榜、对标、卖点、避雷都齐了'
                  : view.gate.items.filter((i) => !i.ok).map((i) => i.label.split('（')[0]).slice(0, 2).join(' · ')}
              </div>
            </Link>

            <Link
              to="/direction#sec-pillars"
              data-testid="ov-pillars"
              className="min-w-0 rounded-xl border border-line/70 bg-paper/40 px-3 py-2.5 transition-colors hover:border-brand/45"
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-small text-ink-soft">五支柱</span>
                <Badge tone={view.pillarG.ok ? 'brand' : 'muted'}>{view.pillarG.ok ? '成调' : '还差'}</Badge>
              </div>
              <div className="mt-1 text-lg font-semibold tabular-nums text-ink">
                {view.pillarG.pct}
                <span className="ml-0.5 text-small font-normal text-ink-soft">%</span>
              </div>
              <div className="mt-0.5 truncate text-small text-ink-soft">
                {view.pillarG.ok
                  ? '定调齐、整体过 60%'
                  : view.corePillar && view.corePillar.pct < 100
                    ? `定调 ${view.corePillar.filled}/${view.corePillar.filledOf} · 缺 ${view.corePillar.missing[0] ?? ''}`
                    : '整体还没到 60%'}
              </div>
            </Link>
            <Link
              to="/revision?type=pillar"
              data-testid="ov-pillar-landing"
              className="min-w-0 rounded-xl border border-line/70 bg-paper/40 px-3 py-2.5 transition-colors hover:border-brand/45"
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-small text-ink-soft">定调落地</span>
                <Badge tone={pillarIssueN ? 'warn' : 'muted'}>
                  {pillarIssueN == null ? '计算中' : pillarIssueN === 0 ? '干净' : '待确认'}
                </Badge>
              </div>
              <div className="mt-1 text-lg font-semibold tabular-nums text-ink">
                {pillarIssueN == null ? '—' : pillarIssueN}
                <span className="ml-0.5 text-small font-normal text-ink-soft">条</span>
              </div>
              <div className="mt-0.5 truncate text-small text-ink-soft">人称 · 情绪 · 母题 · 卖点 查正文</div>
            </Link>
          </div>
        </Card>
      )}

      {/* 四个数：一个主数字撑场面，其余三个只做佐证 */}
      <div className="grid grid-cols-5 gap-3">
        <div className="col-span-2">
          <StatCard
            emphasis
            label="累计正文"
            value={view.written.toLocaleString()}
            unit="字"
            hint={
              <>
                {project.targetWords > 0 ? `目标 ${project.targetWords.toLocaleString()} 字 · 已完成 ${((view.cap?.progress ?? 0) * 100).toFixed(2)}%` : '还没设目标字数'}
                {view.ops.last7AvgWords > 0 && view.weekGapPct != null && (
                  <span className="ml-1.5 tabular-nums">· 较上周 {view.weekGapPct > 0 ? '+' : ''}{view.weekGapPct}%</span>
                )}
              </>
            }
          />
        </div>
        <StatCard
          label="定稿 / 正文"
          value={`${view.done.length} / ${view.withText.length}`}
          unit="章"
          hint={
            view.withText.length === view.sorted.length
              ? `${view.sorted.length} 章细纲都有正文了`
              : `还有 ${view.sorted.length - view.withText.length} 章没正文`
          }
          tone={view.done.length ? 'brand' : 'neutral'}
        />
        <StatCard
          label="伏笔待回收"
          value={view.openForeshadows.length}
          unit="条"
          hint={view.overdue.length ? `${view.overdue.length} 条已过回收章` : '没有逾期'}
          tone={view.overdue.length ? 'danger' : 'brand'}
        />
        <StatCard
          label="连续更新"
          value={view.ops.streak}
          unit="天"
          hint={view.todayWords ? `今天已记 ${view.todayWords.toLocaleString()} 字` : `今天还没记 · 近 7 日均 ${Math.round(view.ops.last7AvgWords).toLocaleString()} 字`}
          tone={view.ops.streak >= 3 ? 'brand' : 'neutral'}
        />
      </div>

      </FoldSection>

      {/* 第22项：结构区——卡片排序、进度、谱系、伏笔、设定、最近 */}
      <FoldSection
        title="结构"
        hint="卡片 · 进度 · 谱系"
        collapsed={isCollapsed(pref.collapsed, 'structure')}
        onToggle={() => setPref({ collapsed: toggleSection(pref.collapsed, 'structure') })}
      >
      {/* 可拖拽排序的整行卡片（顺序由偏好持久化；双栏卡保持原配对布局） */}
      <SortableCards items={visibleCards} onReorder={moveCard} />

      {/* 进度 + 下一步 */}
      <div className="grid gap-3 lg:grid-cols-12">
        <Card title="创作总览" desc="环是章节完成率（有正文章数 / 细纲章数），条是字数完成率（累计字数 / 目标字数）；下面 14 根柱是台账里每天记的字数。" className="lg:col-span-7">
          <div className="flex items-center gap-5">
            <ProgressRing pct={ringPct} ariaLabel="章节完成进度环：有正文章数占细纲章数的百分比">
              <div className="text-center">
                <div className="font-serif text-stat leading-none text-ink">{Math.round(ringPct)}%</div>
                <div className="mt-0.5 text-small text-ink-soft">章节进度</div>
              </div>
            </ProgressRing>
            <div className="min-w-0 flex-1">
              <div className="text-body font-medium leading-snug">
                {view.withText.length
                  ? `${view.withText.length} 章已有正文，还差 ${view.sorted.length - view.withText.length} 章`
                  : '正文还没开始'}
              </div>
              <p className="mt-1 text-small leading-relaxed text-ink-soft">
                全书 {view.written.toLocaleString()} / {project.targetWords ? project.targetWords.toLocaleString() : '未设'} 字 · 按日更{' '}
                 {project.dailyWords > 0
                   ? `${project.dailyWords.toLocaleString()} 字，预计 ${view.cap?.finishDate} 完本`
                   : '还没设日更，算不出完本日期'}
              </p>
              <div className="mt-3">
                <div className="mb-1 text-small text-ink-soft/85">字数进度</div>
                <div className="h-1.5 overflow-hidden rounded-full bg-line">
                  <div
                    className="bar-grow h-full min-w-[2px] rounded-full bg-brand"
                    style={{ width: `${Math.min(100, ((view.cap?.progress ?? 0) * 100))}%` }}
                  />
                </div>
              </div>
              <div className="mt-1 flex justify-between text-small text-ink-soft/85">
                 <span>全书字数 {((view.cap?.progress ?? 0) * 100).toFixed(2)}%</span>
                 <span>缺口 {view.cap?.gap.toLocaleString() ?? '—'} 字</span>
              </div>
            </div>
          </div>

          {/* 14 天节奏：柱子只按台账，没记的天用虚线占位，不猜字数 */}
          <div className="mt-4 border-t border-line pt-3">
            <div className="mb-1.5 flex items-baseline justify-between text-small text-ink-soft/85">
              <span>近 14 天</span>
              <span className="tabular-nums">
                本周 {view.weekThis.toLocaleString()} 字
                {view.weekGapPct != null && (
                  <span className={view.weekGapPct < 0 ? 'text-warn-ink-soft' : 'text-brand'}>
                    · 较上周 {view.weekGapPct > 0 ? '+' : ''}{view.weekGapPct}%
                  </span>
                )}
              </span>
            </div>
            <div role="img" aria-label="近 14 天每日正文字数，今天在最右；虚线表示当天没记台账" className="flex items-end gap-1">
              {view.days14.map((d) => (
                <div key={d.date} className="group flex min-w-0 flex-1 flex-col items-center gap-1">
                  <div className="flex h-9 w-full items-end">
                    {d.words > 0 ? (
                      <div
                        className={`w-full rounded-sm transition-colors ${
                          d.date === view.today ? 'bg-brand' : 'bg-brand/55 group-hover:bg-brand'
                        }`}
                        style={{ height: `${d.h}%` }}
                        title={`${d.date} · ${d.words.toLocaleString()} 字`}
                      />
                    ) : (
                      <div className="w-full border-b border-dashed border-line" style={{ height: 2 }} aria-hidden />
                    )}
                  </div>
                  <span
                    className={`text-small tabular-nums ${
                      d.date === view.today ? 'font-medium text-brand' : 'text-ink-soft/85'
                    }`}
                  >
                    {d.date === view.today ? '今' : d.label}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2 border-t border-line pt-3 text-center">
            <div>
              <div className="font-serif text-stat">{Math.round(view.ops.last7AvgWords).toLocaleString()}</div>
              <div className="text-small text-ink-soft">近 7 日日均字</div>
            </div>
            <div>
              <div className="font-serif text-stat">{view.cap ? view.cap.stockDays : '—'}</div>
              <div className="text-small text-ink-soft">存稿能撑天数</div>
            </div>
            <div>
              <div
                className={`font-serif text-stat ${view.ops.planGapPct != null && view.ops.planGapPct < 0 ? 'text-warn-ink-soft' : ''}`}
              >
                {view.ops.planGapPct == null ? '—' : `${view.ops.planGapPct > 0 ? '+' : ''}${Math.round(view.ops.planGapPct)}%`}
              </div>
              <div className="text-small text-ink-soft">实际 vs 计划日更</div>
            </div>
          </div>
        </Card>

        <Card
          level="secondary"
          title="下一步"
          desc="按红灯优先排的，不用自己想起来。"
          className="lg:col-span-5"
          accent="warn"
          actions={
            view.nextChapter ? (
              <Link to={`/manuscript?index=${view.nextChapter.index}`}>
                <Btn variant="primary" className="px-2.5 py-1 text-small">
                  去写第 {view.nextChapter.index} 章
                </Btn>
              </Link>
            ) : undefined
          }
        >
          <ul className="space-y-2">
            {(todoOpen ? todos : todos.slice(0, 4)).map((t, i) => (
              <li key={t.text}>
                <Link
                  to={t.to}
                  /* 第一条就是「现在该干的那一件事」：给它边框和箭头，别让人自己在一堆灰字里挑 */
                  className={`flex items-start gap-2 rounded-lg px-2 py-1.5 text-small leading-relaxed transition-[color,background-color,border-color,box-shadow,transform,opacity] ${
                    i === 0
                      ? 'border border-line/70 bg-paper/70 font-medium text-ink hover:border-brand/40'
                      : 'hover-row'
                  }`}
                >
                  <span
                    aria-hidden
                    className={`mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full ${
                      t.tone === 'warn' ? 'bg-warn-dot' : t.tone === 'brand' ? 'bg-brand' : 'bg-ink-soft/40'
                    }`}
                  />
                  <span className={`min-w-0 flex-1 ${i === 0 ? 'text-ink' : 'text-ink-soft'}`}>{t.text}</span>
                  {/* 第25项：优先级一眼可判——红灯先办、待办次之、其余建议 */}
                  <span className={`shrink-0 text-small ${
                    t.tone === 'warn' ? 'text-danger-ink' : t.tone === 'brand' ? 'text-brand' : 'text-ink-soft/85'
                  }`}>
                    {t.tone === 'warn' ? '红灯' : t.tone === 'brand' ? '建议' : '待办'}
                  </span>
                  {i === 0 && <span className="shrink-0 text-small text-brand">去 →</span>}
                </Link>
              </li>
            ))}
          </ul>
          {todos.length > 4 && (
            <button
              onClick={() => setTodoOpen((v) => !v)}
              className="mt-1.5 flex w-full items-center justify-between rounded-lg px-2 py-1 text-small text-ink-soft transition-colors hover:bg-paper-deep/60 hover:text-ink"
            >
              <span>{todoOpen ? '收起' : `还有 ${todos.length - 4} 条没排进来`}</span>
              <span className="text-small">{todoOpen ? '−' : '+'}</span>
            </button>
          )}
          {/* 只留这里独有的佐证；定稿数、偏短章、未出场人物已分别在统计卡、最近动过卡、人物谱系卡展示，不重复 */}
          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-3 text-small text-ink-soft">
            <div>
              方向完成度 {view.dir.done}/{view.dir.total}
              {view.dirIssueCount > 0 ? ' · ' + view.dirIssueCount + ' 处红线' : ''}
            </div>
            <div>人物连线 {view.cov.linked}/{view.cov.total}</div>
            <div>追读记录 {view.retentionCount} 章</div>
          </div>
        </Card>
      </div>

      {/* 谱系 + 伏笔 */}
      <div className="grid gap-3 lg:grid-cols-12">
        {!isHidden(pref.hidden, 'characters') && (
        <Card
          level="secondary"
          title="人物谱系"
          desc="谁和谁是什么关系，按关系类型连线；连不上的那个人就是后期会丢的人。"
          className="lg:col-span-7"
          actions={
            <Link to="/characters">
              <Btn className="px-2.5 py-1 text-small">打开人物谱系</Btn>
            </Link>
          }
        >
          {/* 没人或没连线时给 170 就够：空画布撑 300 只会让整行卡片虚高 */}
          <RelationGraph
            characters={data!.characters}
            relations={data!.relations}
            height={data!.characters.length > 2 && data!.relations.length ? 300 : 170}
          />
          <div className="mt-2 flex flex-wrap items-baseline gap-1.5 border-t border-line pt-2.5 text-small text-ink-soft">
            <span className="shrink-0 text-ink-soft/85">还没出场：</span>
            {view.missingChars.length === 0 ? (
              <span className="text-brand">{view.cov.total ? '登记过的人都在正文里出现过' : '还没有登记人物'}</span>
            ) : (
              view.missingChars.slice(0, 8).map((p) => (
                <span key={p.id} className="rounded-md bg-warn-bg px-1.5 py-0.5 text-warn-ink-soft ring-1 ring-inset ring-warn-line/70">
                  {p.name}
                </span>
              ))
            )}
            {view.missingChars.length > 8 && <span>等 {view.missingChars.length} 人</span>}
          </div>
        </Card>
        )}

        {!isHidden(pref.hidden, 'foreshadows') && (
        <Card
          title={`伏笔待回收${view.openForeshadows.length ? ` · ${view.openForeshadows.length} 条` : ''}`}
          desc="按计划回收章排序，过了当前章号的标红。"
          className="lg:col-span-5"
          accent={view.overdue.length ? 'warn' : 'brand'}
          actions={
            <Link to="/foreshadows">
              <Btn className="px-2.5 py-1 text-small">打开伏笔簿</Btn>
            </Link>
          }
        >
          {view.openForeshadows.length === 0 ? (
            <EmptyHint>没有待回收的伏笔。埋点和回收章都记在伏笔簿里，埋了就要标。</EmptyHint>
          ) : (
            <ol className="space-y-2">
              {view.openForeshadows.slice(0, 6).map((f) => {
                const late = f.planChapter != null && f.planChapter <= (view.withText.at(-1)?.index ?? 0)
                return (
                  <li key={f.id} className="flex items-start gap-2 text-small leading-relaxed">
                    <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${late ? 'bg-danger-dot' : 'bg-brand/60'}`} />
                    <span className="min-w-0 flex-1 text-ink-soft">{f.content || '未填写内容'}</span>
                    <span className={`shrink-0 text-small ${late ? 'text-danger-ink' : 'text-ink-soft/85'}`}>
                      {f.planChapter != null ? `第 ${f.planChapter} 章` : '未定'}
                    </span>
                  </li>
                )
              })}
            </ol>
          )}
          <div className="mt-2.5 flex items-center justify-between border-t border-line pt-2.5 text-small text-ink-soft/85">
            <span>共 {view.openForeshadows.length} 条待回收</span>
            <span>{view.openForeshadows.filter((f) => f.planChapter == null).length} 条没定回收章</span>
          </div>
        </Card>
        )}
      </div>


      {/* 设定完备度 + 最近动过的章：一个看「还缺什么」，一个看「刚才写到哪」 */}
      <div className="grid gap-3 lg:grid-cols-12">
        {!isHidden(pref.hidden, 'settings') && (
        <Card
          level="secondary"
          title="设定完备度"
          desc={`地基八项填了 ${view.settingFilled}/8（含人物）。空着的不代表必须写，但写了的才不会在后期打架。`}
          className="lg:col-span-5"
          accent={view.settingFilled >= 6 ? 'brand' : 'neutral'}
          actions={
            <Link to="/setting">
              <Btn className="px-2.5 py-1 text-small">打开设定</Btn>
            </Link>
          }
        >
          <div className="grid grid-cols-2 gap-1.5">
            {view.settingGroups.map((g) => (
              <Link
                key={g.tab}
                to={g.tab === '人物' ? '/characters' : `/setting?tab=${g.tab}`}
                className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-small transition-colors ${
                  g.n
                    ? 'border-line/80 bg-paper/50 text-ink hover:border-brand/40'
                    : 'border-dashed border-line/80 text-ink-soft/85 hover:border-ink-soft/40'
                }`}
              >
                <span className="min-w-0 truncate">{g.tab}</span>
                <span className={`shrink-0 tabular-nums text-small ${g.filled ? 'text-brand' : 'text-ink-soft/85'}`}>
                  {g.total > 1 ? `${g.done}/${g.total}` : g.n ? g.n : '空'}
                </span>
              </Link>
            ))}
          </div>
          <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-line">
            <div className="h-full rounded-full bg-brand/70" style={{ width: `${(view.settingFilled / 8) * 100}%` }} />
          </div>
        </Card>
        )}

        {!isHidden(pref.hidden, 'recent') && (
        <Card
          level="secondary"
          title="最近动过"
          desc="按最后修改时间排，点一行直接进那一章的正文。"
          className="lg:col-span-7"
          actions={
            <Link to="/manuscript">
              <Btn className="px-2.5 py-1 text-small">打开正文</Btn>
            </Link>
          }
        >
          {view.sorted.length === 0 ? (
            <EmptyHint>还没有章节。  细纲里先排十章，正文才有地方落。</EmptyHint>
          ) : (
            <ol className="divide-y divide-line/60">
              {(() => {
                const written = [...view.withText].sort((a, b) => b.updatedAt - a.updatedAt)
                const blanks = view.sorted.filter((c) => !view.withText.includes(c))
                return [...written, ...blanks].slice(0, 5)
              })().map((c) => {
                  const w = countWords(c.content)
                  const target = c.wordTarget || project.chapterWords
                  const short = w > 0 && target > 0 && w < target * 0.6
                  return (
                    <li key={c.id}>
                      <Link
                        to={`/manuscript?index=${c.index}`}
                        className="flex items-center gap-2 rounded-lg px-2 py-2 transition-colors hover-row"
                      >
                        <span className="w-11 shrink-0 text-small tabular-nums text-ink-soft/85">第 {c.index} 章</span>
                        <span className="min-w-0 flex-1 truncate text-small">{c.title || '未命名'}</span>
                        <span className={`shrink-0 text-small tabular-nums ${short ? 'text-warn-ink-soft' : 'text-ink-soft/85'}`}>
                          {w ? `${w.toLocaleString()} 字` : '空'}
                        </span>
                        <span className="w-14 shrink-0 text-right text-small text-ink-soft/85 inline">
                          {agoOf(c.updatedAt)}
                        </span>
                        <Badge tone={isDone(c.status) ? 'brand' : 'neutral'}>{statusLabel(c.status)}</Badge>
                      </Link>
                    </li>
                  )
                })}
            </ol>
          )}
          <div className="mt-2.5 flex items-center justify-between border-t border-line pt-2.5 text-small text-ink-soft/85">
            <span>
              全书 {view.sorted.length} 章 · 平均{' '}
              {view.withText.length ? Math.round(view.written / view.withText.length).toLocaleString() : 0} 字/章
            </span>
            <span className={view.shortChaps.length ? 'text-warn-ink-soft' : ''}>
              {view.shortChaps.length ? `${view.shortChaps.length} 章不到目标的 60%` : '每章都在目标六成以上'}
            </span>
          </div>
        </Card>
        )}
      </div>
      </FoldSection>

      {/* 第22项：运营区——校验、排期、连载表现 */}
      <FoldSection
        title="运营"
        hint="校验 · 排期 · 表现"
        collapsed={isCollapsed(pref.collapsed, 'ops')}
        onToggle={() => setPref({ collapsed: toggleSection(pref.collapsed, 'ops') })}
      >
      {/* 校验 + 排期 */}
      <div className="grid gap-3 lg:grid-cols-12">
        {!isHidden(pref.hidden, 'revision') && (
        <Card
          level="secondary"
          title="修订清单"
          desc="四类规则化校验，命中项按章列在这里。"
          className="lg:col-span-7"
          actions={
            <Link to="/revision">
              <Btn className="px-2.5 py-1 text-small">打开校验</Btn>
            </Link>
          }
        >
          <ul className="space-y-1.5">
            {(['setting', 'alias', 'timeline', 'numeric'] as const).map((type) => {
              const label = { setting: '设定越界', alias: '称谓混用', timeline: '时间线倒序', numeric: '数值冲突' }[type]
              const n = (issues ?? []).filter((i) => i.type === type).length
              return (
                <li key={type}>
                  <Link
                    to={`/revision?type=${type}`}
                    className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-small transition-[color,background-color,border-color] hover-row"
                  >
                    <span
                      aria-hidden
                      className={`grid h-4 w-4 shrink-0 place-items-center rounded-md ${
                        n ? 'bg-warn-bg-strong text-warn-ink-soft' : 'bg-brand/10 text-brand'
                      } text-small`}
                    >
                      {n ? '!' : '✓'}
                    </span>
                    <span className="flex-1 text-ink-soft">{label}</span>
                    <span className={`text-small ${n ? 'text-warn-ink-soft' : 'text-ink-soft/85'}`}>
                      {n ? `${n} 条待确认` : '干净'}
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
          <p className="mt-3 border-t border-line pt-2.5 text-small leading-relaxed text-ink-soft/85">
            已忽略的问题不会重复冒头；忽略记录跟着备份一起走。
          </p>
        </Card>
        )}

        {!isHidden(pref.hidden, 'schedule') && (
        <Card
          level="secondary"
          title="连载排期"
          desc="按现在的日更产能，下一章和完本日期。"
          className="flex flex-col lg:col-span-5"
          bodyClassName="flex flex-1 flex-col"
        >
          <div className="rounded-xl bg-paper px-3.5 py-3">
            <div className="text-small text-ink-soft">下一章</div>
            <div className="mt-0.5 font-serif text-body font-semibold leading-snug">
              {view.nextChapter
                ? `第 ${view.nextChapter.index} 章 · ${view.nextChapter.title || '未命名'}`
                : '细纲里的章都写完了'}
            </div>
            {view.nextChapter?.goal ? (
              <p className="mt-1 line-clamp-2 text-small leading-relaxed text-ink-soft">{view.nextChapter.goal}</p>
            ) : null}
          </div>
          <dl className="mt-3 space-y-1.5 text-small">
            <div className="flex justify-between">
              <dt className="text-ink-soft">预计完本</dt>
              <dd className="font-medium">{view.cap?.finishDate ?? '未设置'}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ink-soft">还需写作日</dt>
              <dd className="font-medium">{view.cap ? `${view.cap.workDays.toLocaleString()} 天` : '—'}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ink-soft">存稿风险</dt>
              <dd>
                {view.cap ? (
                  <Badge tone={view.cap.risk === 'ok' ? 'brand' : view.cap.risk === 'warn' ? 'warn' : 'danger'}>
                    {view.cap.risk === 'ok' ? '有缓冲' : view.cap.risk === 'warn' ? '缓冲不足' : '写一章更一章'}
                  </Badge>
                ) : (
                  <span className="text-ink-soft">未设置日更</span>
                )}
              </dd>
            </div>
          </dl>
          <Link to="/ops" className="mt-auto block pt-3">
            <Btn className="w-full px-2 py-1.5 text-small">去运营页看曲线和台账</Btn>
          </Link>
        </Card>
        )}
      </div>
      </FoldSection>

    </div>
  )
}

export function OverviewPage() {
  return (
    <RequireProject>
      <OverviewInner />
    </RequireProject>
  )
}

