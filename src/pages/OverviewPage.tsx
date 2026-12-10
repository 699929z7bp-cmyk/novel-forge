import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { chaptersOf, projectById } from '../db/queries'
import type { ChapterRow, ForeshadowRow } from '../db/types'
import { RequireProject } from '../components/RequireProject'
import { RelationGraph } from '../components/RelationGraph'
import { PageSkeleton, Badge, Btn, Card, EmptyHint, ProgressBar, ProgressRing, StatCard } from '../components/ui'
import { useApp } from '../store/app'
import { countWords } from '../lib/rules'
import { runChecks } from '../lib/checks'
import { capacity, opsStats, todayStr, fmtDate } from '../lib/ops'
import { directionProgress, directionIssues } from '../lib/direction'
import { relationCoverage } from '../lib/relations'
import { chapterVolume } from '../lib/volumes'
import { getSyncState, subscribeSync, type AutoSyncState } from '../lib/autosync'
import { wordsOf } from '../lib/stats'

const DAY = 86400000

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

const VERDICT_TEXT: Record<string, string> = {
  doing: '决定做',
  not: '判定不做',
  pivot: '换角度',
}

/**
 * 总览：一本书的工作台。
 * 顺序按「作者每天真正会看的顺序」：这本书走到哪一步 → 总量 → 这周该写什么 →
 * 会被这些数字影响的东西（人物、伏笔、年表）→ 机器挑出来的毛病 → 排期与出入口。
 */
function OverviewInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  const checksCfg = useApp((s) => s.checks)
  const opsCfg = useApp((s) => s.ops)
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
    }
  }, [projectId])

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
    return [
      d.chapters.length,
      d.characters.length,
      d.constraints.length,
      d.numericFacts.length,
      d.dismissed.length,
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
          config: checksCfg,
        }).filter((i) => !d.dismissed.some((x) => x.key === i.key)),
      )
    }, 5000)
    return () => window.clearTimeout(id)
  }, [checksKey, checksCfg])

  const view = useMemo(() => {
    if (!data || !data.project) return null
    const { project, chapters, characters, relations, foreshadows, volumes } = data
    const sorted = [...chapters].sort((a, b) => a.index - b.index)
    const written = wordsOf(sorted)
    const withText = sorted.filter((c) => countWords(c.content) > 0)
    const done = sorted.filter((c) => c.status === 'done')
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

    const maxIndex = sorted.length ? sorted[sorted.length - 1].index : 0
    const openForeshadows: ForeshadowRow[] = foreshadows
      .filter((f) => !f.resolved)
      .sort((a, b) => (a.planChapter ?? 9999) - (b.planChapter ?? 9999))
    const overdue = openForeshadows.filter((f) => f.planChapter != null && f.planChapter <= maxIndex)

    const nextChapter: ChapterRow | undefined =
      withText.length === sorted.length ? undefined : sorted.find((c) => countWords(c.content) === 0)

    const dir = directionProgress(data.direction)
    const dirIssues = directionIssues(data.direction, project, sorted, characters)
    const cov = relationCoverage(characters, relations)
    const tl = [...data.timeline].sort((a, b) => a.order - b.order || (a.when || '').localeCompare(b.when || ''))

    /** 全书正文拼一起，用来判断某个登记过的人到底出没出场 */
    const allText = withText.map((c) => c.content).join('\n')
    const missingChars = characters.filter(
      (p) => p.name && !allText.includes(p.name) && !(p.aliases ?? []).some((a) => a && allText.includes(a)),
    )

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

    /** 设定八栏：一类都没填的，说明这一栏根本没用起来 */
    const settingGroups = [
      { tab: '世界观', n: data.worldDims.length },
      { tab: '年表', n: data.timeline.length },
      { tab: '金手指', n: data.goldenFingers.length },
      { tab: '人物', n: characters.length },
      { tab: '力量体系', n: data.powerSystems?.tiers?.length ?? 0 },
      { tab: '名词表', n: data.terms.length },
      { tab: '约束词典', n: data.constraints.length },
      { tab: '数值表', n: data.numericFacts.length },
    ]
    const settingFilled = settingGroups.filter((g) => g.n > 0).length

    /** 九阶段：每一步用「有没有可用的东西」判断，不看有没有点过 */
    const stageList = [
      {
        to: '/setup',
        n: '①',
        label: '选题',
        done: !!(project.pitch || project.topicLine),
        val: project.channel || '没写卖点',
      },
      {
        to: '/verify',
        n: '②',
        label: '验证',
        done: !!project.verdict,
        val: project.verdict ? VERDICT_TEXT[project.verdict] ?? '已验证' : '未下结论',
      },
      { to: '/direction', n: '③', label: '方向', done: dir.total > 0 && dir.done === dir.total, val: `${dir.done}/${dir.total}` },
      { to: '/setting', n: '④', label: '设定', done: settingFilled >= 5, val: `${settingFilled}/8 类` },
      {
        to: '/outline',
        n: '⑤',
        label: '大纲',
        done: volumes.length > 0,
        // 能算出下一章落在哪一卷，就说「第 N 卷」，比光说卷数有用
        val: (() => {
          const cur = nextChapter ? chapterVolume(volumes, nextChapter.index) : undefined
          return cur ? `第 ${cur.index} 卷` : `${volumes.length} 卷`
        })(),
      },
      { to: '/chapters', n: '⑥', label: '细纲', done: sorted.length > 0, val: `${sorted.length} 章` },
      {
        to: '/manuscript',
        n: '⑦',
        label: '正文',
        done: sorted.length > 0 && withText.length === sorted.length,
        val: `${withText.length}/${sorted.length} 章`,
      },
      {
        to: '/ops',
        n: '⑧',
        label: '运营',
        done: data.opsDaily.length > 0 || data.retention.length > 0,
        val: data.opsDaily.length ? `${data.opsDaily.length} 天台账` : '没记',
      },
      {
        to: '/revision',
        n: '⑨',
        label: '修订',
        done: false,
        val: '校验中…',
      },
    ]
    const stageDone = stageList.filter((s) => s.done).length
    const currentStage = stageList.find((s) => !s.done)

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
    for (const d of days14) d.h = d.words ? Math.max(8, Math.round((d.words / maxWords) * 100)) : 4

    // 下一步：把「现在最该补的那一件事」排在最前，最多三条
    const todos: { text: string; to: string; tone: 'warn' | 'brand' | 'neutral' }[] = []
    if (overdue.length) {
      todos.push({ text: `${overdue.length} 条伏笔已经过了回收章`, to: '/foreshadows', tone: 'warn' })
    }
    if (dir.done < dir.total || dirIssues.length) {
      todos.push({ text: `创作方向 ${dir.done}/${dir.total}，先定死视角和爽点`, to: '/direction', tone: 'warn' })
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

    return {
      project,
      sorted,
      written,
      withText,
      done,
      planned,
      cap,
      ops,
      openForeshadows,
      overdue,
      nextChapter,
      lastEdited,
      lastWritten,
      dir,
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
      missingChars,
      shortChaps,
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
  const ringPct = view.sorted.length ? (view.withText.length / view.sorted.length) * 100 : 0
  const syncText =
    sync.phase === 'syncing'
      ? '正在存到云端…'
      : sync.phase === 'offline'
        ? '离线，改动先攒着'
        : sync.error
          ? `云端提示：${sync.error}`
          : sync.at
            ? `已存到云端 · ${agoOf(sync.at)}`
            : '书都在云端，改完自动存'
  const syncTone =
    sync.phase === 'offline' || sync.error ? 'text-amber-700' : sync.phase === 'syncing' ? 'text-brand' : 'text-ink-soft'
  const continueIndex = view.nextChapter?.index ?? view.lastWritten?.index ?? view.lastEdited?.index


  return (
    <div className="space-y-4">
      {/* 主视觉：书名 + 一条能直接开写的入口 + 备份状态 */}
      <section className="hero-paper card-primary relative overflow-hidden px-6 py-5">
        {/* 右侧竖排书名 + 一枚朱印：书名是内容，印章是「这本已归档」的意思，都不是纯装饰 */}
        <div aria-hidden className="pointer-events-none absolute right-6 top-5 hidden sm:block">
          <span className="stamp h-12 w-12 rotate-[-2deg] font-serif text-[13px] leading-none">
            <span className="[writing-mode:vertical-rl] tracking-[0.08em]">
              {(project.title || '未名').slice(0, 2)}
            </span>
          </span>
        </div>

        <div className="relative min-w-0 sm:pr-28">
          <div className="text-micro tracking-[0.2em] text-ink-soft">创作工作台</div>
          <h1 className="letterpress mt-1.5 font-serif text-display leading-[1.14] tracking-tight text-ink">
            {project.title || '未命名作品'}
          </h1>
          <p className="mt-2 max-w-2xl text-small leading-relaxed text-ink-soft">
            {project.pitch || project.topicLine || '还没写卖点。① 选题里那句「谁 + 困境 + 手段 + 回报」值得先写出来。'}
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {[project.genreGroup, ...project.subGenres, project.channel, ...project.tags].filter(Boolean).map((t) => (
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
            </span>
            <span className="tabular-nums">
              细纲 {view.sorted.length} 章 · 按字数约 {view.planned} 章 · {view.volumes.length} 卷
            </span>
          </div>
          {/* 云端状态安静地挂在这里：作者不需要知道同步是个动作，只需要知道字没丢 */}
          <span className={`rounded-[6px] px-1.5 py-0.5 ${syncTone}`} title="改完自动上传；换电脑登录同一个账号就拉回来">
            {syncText}
          </span>
        </div>
      </section>

      {/* 九阶段：总览先说清「这本书走到哪一步了」 */}
      <Card
        title="九阶段流水线"
        desc="机器只记录，判断留给你。点哪一步就进哪一页。"
        actions={
          <span className="text-[10.5px] tabular-nums text-ink-soft">
            已完成 {stageDone}/9
            {currentStage && ` · 下一步 ${currentStage.n}`}
          </span>
        }
      >
        <ol className="flex flex-wrap gap-2">
          {stageList.map((s) => {
            const active = currentStage?.to === s.to
            return (
              <li key={s.to} className="min-w-0 grow basis-[30%] sm:basis-[104px]">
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
                    <span className={`text-[10px] ${s.done ? 'text-brand' : 'text-ink-soft/85'}`}>{s.n}</span>
                    <span className={`text-[10px] ${s.done ? 'text-brand' : active ? 'text-brand/70' : 'text-ink-soft/85'}`}>
                      {s.done ? '✓' : active ? '●' : '○'}
                    </span>
                  </div>
                  <div className={`text-[11.5px] font-medium ${s.done || active ? 'text-ink' : 'text-ink-soft/85'}`}>
                    {s.label}
                  </div>
                  <div className="truncate text-[10px] tabular-nums text-ink-soft/85">{s.val}</div>
                </Link>
              </li>
            )
          })}
        </ol>
      </Card>

      {/* 四个数：一个主数字撑场面，其余三个只做佐证 */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <div className="col-span-2">
          <StatCard
            emphasis
            label="累计正文"
            value={view.written.toLocaleString()}
            unit="字"
            hint={`目标 ${project.targetWords.toLocaleString()} 字 · 已完成 ${((view.cap?.progress ?? 0) * 100).toFixed(2)}%`}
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

      {/* 进度 + 下一步 */}
      <div className="grid gap-3 lg:grid-cols-12">
        <Card title="创作总览" desc="字数进度按整本目标算；下面 14 根柱是台账里每天记的字数。" className="lg:col-span-7">
          <div className="flex items-center gap-5">
            <ProgressRing pct={ringPct}>
              <div className="text-center">
                <div className="font-serif text-[17px] leading-none text-ink">{Math.round(ringPct)}%</div>
                <div className="mt-0.5 text-[10px] text-ink-soft">已写正文</div>
              </div>
            </ProgressRing>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium leading-snug">
                {view.withText.length
                  ? `${view.withText.length} 章已有正文，还差 ${view.sorted.length - view.withText.length} 章`
                  : '正文还没开始'}
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-ink-soft">
                全书 {view.written.toLocaleString()} / {project.targetWords.toLocaleString()} 字 · 按日更{' '}
                 {project.dailyWords > 0
                   ? `${project.dailyWords.toLocaleString()} 字，预计 ${view.cap?.finishDate} 完本`
                   : '还没设日更，算不出完本日期'}
              </p>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-line">
                <div
                  className="bar-grow h-full min-w-[2px] rounded-full bg-brand"
                   style={{ width: `${Math.min(100, ((view.cap?.progress ?? 0) * 100))}%` }}
                />
              </div>
              <div className="mt-1 flex justify-between text-[10px] text-ink-soft/85">
                 <span>整本 {((view.cap?.progress ?? 0) * 100).toFixed(2)}%</span>
                 <span>缺口 {view.cap?.gap.toLocaleString() ?? '—'} 字</span>
              </div>
            </div>
          </div>

          {/* 14 天节奏：柱子只按台账，没记就是空柱，不猜 */}
          <div className="mt-4 border-t border-line pt-3">
            <div className="mb-1.5 flex items-baseline justify-between text-[10px] text-ink-soft/85">
              <span>近 14 天</span>
              <span className="tabular-nums">
                最佳一天 {view.ops.bestDay ? `${view.ops.bestDay.words.toLocaleString()} 字` : '—'}
              </span>
            </div>
            <div className="flex items-end gap-1">
              {view.days14.map((d) => (
                <div key={d.date} className="group flex min-w-0 flex-1 flex-col items-center gap-1">
                  <div className="flex h-9 w-full items-end">
                    <div
                      className={`w-full rounded-sm transition-colors ${
                        d.date === view.today
                          ? 'bg-brand'
                          : d.words
                            ? 'bg-brand/60 group-hover:bg-brand'
                            : 'bg-line/70'
                      }`}
                      style={{ height: `${d.h}%` }}
                      title={`${d.date} · ${d.words ? `${d.words.toLocaleString()} 字` : '没记'}`}
                    />
                  </div>
                  <span
                    className={`text-[10.5px] tabular-nums ${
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
              <div className="font-serif text-base">{Math.round(view.ops.last7AvgWords).toLocaleString()}</div>
              <div className="text-[10px] text-ink-soft">近 7 日日均字</div>
            </div>
            <div>
              <div className="font-serif text-base">{view.cap ? view.cap.stockDays : '—'}</div>
              <div className="text-[10px] text-ink-soft">存稿能撑天数</div>
            </div>
            <div>
              <div
                className={`font-serif text-base ${view.ops.planGapPct != null && view.ops.planGapPct < 0 ? 'text-amber-700' : ''}`}
              >
                {view.ops.planGapPct == null ? '—' : `${view.ops.planGapPct > 0 ? '+' : ''}${Math.round(view.ops.planGapPct)}%`}
              </div>
              <div className="text-[10px] text-ink-soft">实际 vs 计划日更</div>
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
                <Btn variant="primary" className="px-2.5 py-1 text-[11px]">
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
                  className={`flex items-start gap-2 rounded-lg px-2 py-1.5 text-[11.5px] leading-relaxed transition-[color,background-color,border-color,box-shadow,transform,opacity] ${
                    i === 0
                      ? 'border border-line/70 bg-paper/70 font-medium text-ink hover:border-brand/40'
                      : 'hover-row'
                  }`}
                >
                  <span
                    className={`mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full ${
                      t.tone === 'warn' ? 'bg-amber-500' : t.tone === 'brand' ? 'bg-brand' : 'bg-ink-soft/40'
                    }`}
                  />
                  <span className={`min-w-0 flex-1 ${i === 0 ? 'text-ink' : 'text-ink-soft'}`}>{t.text}</span>
                  {i === 0 && <span className="shrink-0 text-[10.5px] text-brand">去 →</span>}
                </Link>
              </li>
            ))}
          </ul>
          {todos.length > 4 && (
            <button
              onClick={() => setTodoOpen((v) => !v)}
              className="mt-1.5 flex w-full items-center justify-between rounded-lg px-2 py-1 text-[10.5px] text-ink-soft transition-colors hover:bg-paper-deep/60 hover:text-ink"
            >
              <span>{todoOpen ? '收起' : `还有 ${todos.length - 4} 条没排进来`}</span>
              <span className="text-[11px]">{todoOpen ? '−' : '+'}</span>
            </button>
          )}
          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-3 text-[10.5px] text-ink-soft">
            <div>方向完成度 {view.dir.done}/{view.dir.total}</div>
            <div>人物连线 {view.cov.linked}/{view.cov.total}</div>
            <div>追读记录 {view.retentionCount} 章</div>
            <div>已定稿 {view.done.length} 章</div>
            <div className={view.shortChaps.length ? 'text-amber-700' : ''}>偏短章 {view.shortChaps.length} 章</div>
            <div className={view.missingChars.length ? 'text-amber-700' : ''}>未出场人物 {view.missingChars.length} 人</div>
          </div>
        </Card>
      </div>

      {/* 谱系 + 伏笔 */}
      <div className="grid gap-3 lg:grid-cols-12">
        <Card
          level="secondary"
          title="人物谱系"
          desc="谁和谁是什么关系，按关系类型连线；连不上的那个人就是后期会丢的人。"
          className="lg:col-span-7"
          actions={
            <Link to="/characters">
              <Btn className="px-2.5 py-1 text-[11px]">打开人物谱系</Btn>
            </Link>
          }
        >
          {/* 没人或没连线时给 170 就够：空画布撑 300 只会让整行卡片虚高 */}
          <RelationGraph
            characters={data!.characters}
            relations={data!.relations}
            height={data!.characters.length > 2 && data!.relations.length ? 300 : 170}
          />
          <div className="mt-2 flex flex-wrap items-baseline gap-1.5 border-t border-line pt-2.5 text-[10.5px] text-ink-soft">
            <span className="shrink-0 text-ink-soft/85">还没出场：</span>
            {view.missingChars.length === 0 ? (
              <span className="text-brand">{view.cov.total ? '登记过的人都在正文里出现过' : '还没有登记人物'}</span>
            ) : (
              view.missingChars.slice(0, 8).map((p) => (
                <span key={p.id} className="rounded-md bg-amber-50 px-1.5 py-0.5 text-amber-800 ring-1 ring-inset ring-amber-200/70">
                  {p.name}
                </span>
              ))
            )}
            {view.missingChars.length > 8 && <span>等 {view.missingChars.length} 人</span>}
          </div>
        </Card>

        <Card
          title={`伏笔待回收${view.openForeshadows.length ? ` · ${view.openForeshadows.length} 条` : ''}`}
          desc="按计划回收章排序，过了当前章号的标红。"
          className="lg:col-span-5"
          accent={view.overdue.length ? 'warn' : 'brand'}
          actions={
            <Link to="/foreshadows">
              <Btn className="px-2.5 py-1 text-[11px]">打开伏笔簿</Btn>
            </Link>
          }
        >
          {view.openForeshadows.length === 0 ? (
            <EmptyHint>没有待回收的伏笔。埋点和回收章都记在伏笔簿里，埋了就要标。</EmptyHint>
          ) : (
            <ol className="space-y-2">
              {view.openForeshadows.slice(0, 6).map((f) => {
                const late = f.planChapter != null && f.planChapter <= (view.sorted.at(-1)?.index ?? 0)
                return (
                  <li key={f.id} className="flex items-start gap-2 text-[11.5px] leading-relaxed">
                    <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${late ? 'bg-red-500' : 'bg-brand/60'}`} />
                    <span className="min-w-0 flex-1 text-ink-soft">{f.content || '未填写内容'}</span>
                    <span className={`shrink-0 text-[10px] ${late ? 'text-red-600' : 'text-ink-soft/85'}`}>
                      {f.planChapter != null ? `第 ${f.planChapter} 章` : '未定'}
                    </span>
                  </li>
                )
              })}
            </ol>
          )}
          <div className="mt-2.5 flex items-center justify-between border-t border-line pt-2.5 text-[10px] text-ink-soft/85">
            <span>共 {view.openForeshadows.length} 条待回收</span>
            <span>{view.openForeshadows.filter((f) => f.planChapter == null).length} 条没定回收章</span>
          </div>
        </Card>
      </div>

      {/* 年表：写正文时最常回来查「这件事到底多少年前」，所以给一整行横向铺开 */}
      <Card
          level="secondary"
        title="架空年表"
        desc="按发生顺序排的历史节点。每条的重点是最后那栏「波及到现在什么」。"
        actions={
          <Link to="/setting?tab=年表">
            <Btn className="px-2.5 py-1 text-[11px]">打开年表</Btn>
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
                <div className="text-[10px] tabular-nums text-ink-soft/85">{t.when || `第 ${t.order} 条`}</div>
                <div className="mt-0.5 truncate text-[13px] font-medium">{t.name || '未命名'}</div>
                <p className="mt-1 line-clamp-2 text-[10.5px] leading-relaxed text-ink-soft">
                  {t.effect || t.detail || '还没写波及到现在什么'}
                </p>
              </li>
            ))}
            </ol>
          </div>
        )}
      </Card>

      {/* 设定完备度 + 最近动过的章：一个看「还缺什么」，一个看「刚才写到哪」 */}
      <div className="grid gap-3 lg:grid-cols-12">
        <Card
          level="secondary"
          title="设定完备度"
          desc={`八栏填了 ${view.settingFilled}/8。空着的栏位不代表必须写，但写了的才不会在后期打架。`}
          className="lg:col-span-5"
          accent={view.settingFilled >= 6 ? 'brand' : 'neutral'}
          actions={
            <Link to="/setting">
              <Btn className="px-2.5 py-1 text-[11px]">打开设定</Btn>
            </Link>
          }
        >
          <div className="grid grid-cols-2 gap-1.5">
            {view.settingGroups.map((g) => (
              <Link
                key={g.tab}
                to={`/setting?tab=${g.tab}`}
                className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] transition-colors ${
                  g.n
                    ? 'border-line/80 bg-paper/50 text-ink hover:border-brand/40'
                    : 'border-dashed border-line/80 text-ink-soft/85 hover:border-ink-soft/40'
                }`}
              >
                <span className="min-w-0 truncate">{g.tab}</span>
                <span className={`shrink-0 tabular-nums text-[10px] ${g.n ? 'text-brand' : 'text-ink-soft/85'}`}>
                  {g.n || '空'}
                </span>
              </Link>
            ))}
          </div>
          <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-line">
            <div className="h-full rounded-full bg-brand/70" style={{ width: `${(view.settingFilled / 8) * 100}%` }} />
          </div>
        </Card>

        <Card
          level="secondary"
          title="最近动过"
          desc="按最后修改时间排，点一行直接进那一章的正文。"
          className="lg:col-span-7"
          actions={
            <Link to="/manuscript">
              <Btn className="px-2.5 py-1 text-[11px]">打开正文</Btn>
            </Link>
          }
        >
          {view.sorted.length === 0 ? (
            <EmptyHint>还没有章节。⑥ 细纲里先排十章，正文才有地方落。</EmptyHint>
          ) : (
            <ol className="divide-y divide-line/60">
              {[...view.sorted]
                .sort((a, b) => b.updatedAt - a.updatedAt)
                .slice(0, 5)
                .map((c) => {
                  const w = countWords(c.content)
                  const target = c.wordTarget || project.chapterWords
                  const short = w > 0 && target > 0 && w < target * 0.6
                  return (
                    <li key={c.id}>
                      <Link
                        to={`/manuscript?index=${c.index}`}
                        className="flex items-center gap-2 rounded-lg px-2 py-2 transition-colors hover-row"
                      >
                        <span className="w-11 shrink-0 text-[10px] tabular-nums text-ink-soft/85">第 {c.index} 章</span>
                        <span className="min-w-0 flex-1 truncate text-[11.5px]">{c.title || '未命名'}</span>
                        <span className={`shrink-0 text-[10px] tabular-nums ${short ? 'text-amber-700' : 'text-ink-soft/85'}`}>
                          {w ? `${w.toLocaleString()} 字` : '空'}
                        </span>
                        <span className="hidden w-14 shrink-0 text-right text-[10px] text-ink-soft/85 sm:inline">
                          {agoOf(c.updatedAt)}
                        </span>
                        <Badge tone={c.status === 'done' ? 'brand' : 'neutral'}>{c.status === 'done' ? '定稿' : '草稿'}</Badge>
                      </Link>
                    </li>
                  )
                })}
            </ol>
          )}
          <div className="mt-2.5 flex items-center justify-between border-t border-line pt-2.5 text-[10px] text-ink-soft/85">
            <span>
              全书 {view.sorted.length} 章 · 平均{' '}
              {view.withText.length ? Math.round(view.written / view.withText.length).toLocaleString() : 0} 字/章
            </span>
            <span className={view.shortChaps.length ? 'text-amber-700' : ''}>
              {view.shortChaps.length ? `${view.shortChaps.length} 章不到目标的 60%` : '每章都在目标六成以上'}
            </span>
          </div>
        </Card>
      </div>

      {/* 校验 + 排期 */}
      <div className="grid gap-3 lg:grid-cols-12">
        <Card
          level="secondary"
          title="修订清单"
          desc="四类规则化校验，机器只负责找出来，是不是错你判断。"
          className="lg:col-span-7"
          actions={
            <Link to="/revision">
              <Btn className="px-2.5 py-1 text-[11px]">打开校验</Btn>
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
                    className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-[11.5px] transition-[color,background-color,border-color] hover-row"
                  >
                    <span
                      className={`grid h-4 w-4 shrink-0 place-items-center rounded-md ${
                        n ? 'bg-amber-100 text-amber-700' : 'bg-brand/10 text-brand'
                      } text-[10px]`}
                    >
                      {n ? '!' : '✓'}
                    </span>
                    <span className="flex-1 text-ink-soft">{label}</span>
                    <span className={`text-[10px] ${n ? 'text-amber-700' : 'text-ink-soft/85'}`}>
                      {n ? `${n} 条待确认` : '干净'}
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
          <p className="mt-3 border-t border-line pt-2.5 text-[10.5px] leading-relaxed text-ink-soft/85">
            已忽略的问题不会重复冒头；忽略记录跟着备份一起走。
          </p>
        </Card>

        <Card
          level="secondary"
          title="连载排期"
          desc="按现在的日更产能，下一章和完本日期。"
          className="flex flex-col lg:col-span-5"
          bodyClassName="flex flex-1 flex-col"
        >
          <div className="rounded-xl bg-paper px-3.5 py-3">
            <div className="text-[10.5px] text-ink-soft">下一章</div>
            <div className="mt-0.5 font-serif text-[17px] leading-snug">
              {view.nextChapter
                ? `第 ${view.nextChapter.index} 章 · ${view.nextChapter.title || '未命名'}`
                : '细纲里的章都写完了'}
            </div>
            {view.nextChapter?.goal ? (
              <p className="mt-1 line-clamp-2 text-[10.5px] leading-relaxed text-ink-soft">{view.nextChapter.goal}</p>
            ) : null}
          </div>
          <dl className="mt-3 space-y-1.5 text-[11px]">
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
            <Btn className="w-full px-2 py-1.5 text-[11px]">去运营页看曲线和台账</Btn>
          </Link>
        </Card>
      </div>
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
