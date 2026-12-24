import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { chaptersOf } from '../db/queries'
import type { Issue, IssueType } from '../lib/checks'
import type { ChapterRow } from '../db/types'
import { ISSUE_TYPES, runChecks, TYPE_DESC, TYPE_LABEL } from '../lib/checks'
import { pillarValues } from '../lib/directionPillars'
import { RequireProject } from '../components/RequireProject'
import { PageSkeleton, Badge, Btn, Checkbox, EmptyHint, Input, PageHeader, Section, Select } from '../components/ui'
import { ConfirmButton } from '../components/ConfirmButton'
import { NextStepBar } from '../components/NextStepBar'
import { StyleReport } from '../components/StyleReport'
import { measureStyle, styleNotes } from '../lib/directionBrief'
import { useApp } from '../store/app'
import { toast } from '../lib/toast'
import { Dialog } from '../components/Dialog'

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/* 校验页忽略清单：键名收进 nf: 契约；顺手把老版本 novel-forge-checklist-* 的数据搬过来，别丢用户已忽略项 */
const checklistKey = (projectId: number) => `nf:checklist-${projectId}`
const legacyChecklistKey = (projectId: number) => `novel-forge-checklist-${projectId}`
function readChecklist(projectId: number): string[] {
  const key = checklistKey(projectId)
  const legacy = legacyChecklistKey(projectId)
  try {
    const raw = localStorage.getItem(key)
    if (raw !== null) return JSON.parse(raw) as string[]
    // 新键没有 → 读旧键，搬到新键并删旧键（一次性迁移，幂等）
    const old = localStorage.getItem(legacy)
    if (old === null) return []
    const parsed = JSON.parse(old) as string[]
    localStorage.setItem(key, JSON.stringify(parsed))
    localStorage.removeItem(legacy)
    return parsed
  } catch {
    return []
  }
}

function Highlight({ text, hits }: { text: string; hits: string[] }) {
  const real = hits.filter(Boolean)
  if (!text || !real.length) return <>{text}</>
  const re = new RegExp(`(${real.map(esc).join('|')})`, 'g')
  const parts = text.split(re)
  return (
    <>
      {parts.map((seg, i) =>
        real.includes(seg) ? (
          <mark key={i} className="rounded-md bg-warn-line/70 px-0.5 text-ink">
            {seg}
          </mark>
        ) : (
          <span key={i}>{seg}</span>
        ),
      )}
    </>
  )
}

const CHECKLIST = [
  '主线是否闭合（所有伏笔回收了吗）',
  '战力 / 等级是否后期膨胀失控',
  '配角是否有头无尾（出场了但没交代结局）',
  '前后设定冲突（用一致性库全量比对）',
  '冗长段落（读者评论集中跳过的部分）',
  '结局是否兑现了开篇的承诺',
]

function Checklist({ done, onToggle }: { done: string[]; onToggle: (label: string) => void }) {
  return (
    <div className="space-y-1.5">
      {CHECKLIST.map((label) => {
        const on = done.includes(label)
        return (
          <label
            key={label}
            className="flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 text-small leading-relaxed transition-[color,background-color,border-color,box-shadow,transform,opacity] hover-row"
          >
            <Checkbox size="sm" className="mt-0.5" checked={on} onChange={() => onToggle(label)} />
            <span className={on ? 'text-ink-soft/85 line-through' : 'text-ink'}>{label}</span>
          </label>
        )
      })}
      <div className="px-2 pt-1 text-small text-ink-soft/85">
        已勾选 {done.length} / {CHECKLIST.length}
        {done.length === CHECKLIST.length && ' · 这一版可以发了'}
      </div>
    </div>
  )
}

function IssueCard({
  issue,
  onIgnore,
  onGo,
  ignored,
  ignoreReason,
}: {
  issue: Issue
  onIgnore?: () => void
  onGo?: () => void
  ignored?: boolean
  ignoreReason?: string
}) {
  return (
    <div
      className={`rounded-lg border px-3 py-2.5 ${
        ignored
          ? 'border-line bg-paper/60 opacity-70'
          : issue.level === 'red'
            ? 'border-danger-line bg-danger-bg/60'
            : 'border-warn-line bg-warn-bg/50'
      }`}
    >
      {/* 窄屏两个按钮并排挤在右边会把正文压成一条：宽屏照旧右侧竖排，窄屏挪到正文下面一行 */}
      <div className="flex flex-row items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={issue.level === 'red' ? 'danger' : 'warn'}>{TYPE_LABEL[issue.type]}</Badge>
            <span className="text-small font-medium text-ink">{issue.title}</span>
          </div>
          <p className="mt-1 text-small leading-relaxed text-ink-soft">{issue.detail}</p>
          {ignored && ignoreReason && (
            <p className="mt-1 rounded-md border border-line/70 bg-paper/60 px-2 py-1 text-small leading-relaxed text-ink-soft/85">
              忽略理由：{ignoreReason}
            </p>
          )}
          {issue.snippet && (
            <p className="mt-1.5 rounded-md border border-line/70 bg-surface/70 px-2 py-1.5 text-small leading-relaxed text-ink-soft">
              …<Highlight text={issue.snippet} hits={issue.hits} />…
            </p>
          )}
        </div>
        <div className="flex shrink-0 gap-1 flex-col items-end self-auto">
          {onGo && (
            <button onClick={onGo} className="tap active:bg-paper-deep inline-flex h-6 items-center rounded-md px-1.5 text-small text-ink-soft transition-[color,background-color,border-color,box-shadow,transform,opacity] hover:bg-surface hover:text-ink">
              去第 {issue.chapterIndex} 章 →
            </button>
          )}
          {onIgnore && (
            <button onClick={onIgnore} className="tap active:bg-paper-deep inline-flex h-6 items-center rounded-md px-1.5 text-small text-ink-soft/85 transition-[color,background-color,border-color,box-shadow,transform,opacity] hover:bg-surface hover:text-ink">
              忽略
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

/** 修订是按章改的，不是按类型改的：同一章的问题聚在一起，一次翻到那一章就全处理完 */
function groupByChapter(issues: Issue[]): [number, Issue[]][] {
  const map = new Map<number, Issue[]>()
  for (const i of issues) {
    const list = map.get(i.chapterIndex)
    if (list) list.push(i)
    else map.set(i.chapterIndex, [i])
  }
  return [...map.entries()].sort((a, b) => a[0] - b[0])
}

/**
 * 文风对照：方向页选了「白描快节奏」，正文实际平均 40 字一句，这个选择就只是标签。
 * 这里只做「选择 vs 实际」的并排，不替用户判好坏；样本不到 500 字不量。
 */
const adoptedKey = (projectId: number) => `nf:style-adopted-${projectId}`
function readAdopted(projectId: number): string[] {
  try {
    const raw = localStorage.getItem(adoptedKey(projectId))
    return raw ? (JSON.parse(raw) as string[]) : []
  } catch {
    return []
  }
}

function StyleCompare({ choice, line, chapters, projectId }: { choice: string; line?: string; chapters: ChapterRow[]; projectId: number }) {
  const m = useMemo(() => measureStyle(chapters), [chapters])
  const notes = useMemo(() => styleNotes(choice, m), [choice, m])
  const [adopted, setAdopted] = useState<string[]>(() => readAdopted(projectId))
  useEffect(() => setAdopted(readAdopted(projectId)), [projectId])
  const toggleAdopt = (key: string) => {
    setAdopted((prev) => {
      const next = prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key]
      localStorage.setItem(adoptedKey(projectId), JSON.stringify(next))
      return next
    })
  }
  const pct = (x: number) => `${Math.round(x * 100)}%`
  return (
    <Section
      title="文风对照"
      desc={`方向页选的是「${choice}」，这里拿它跟实际写出来的句子比。只出注意，不改判定。`}
    >
      {m.words < 500 ? (
        <p className="text-small leading-relaxed text-ink-soft">
          已写 {m.words} 字，样本太少（低于 500 字），量句长没有意义。先写够一章再看。
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-small tabular-nums text-ink-soft">
            <span>平均句长 {m.avgSentence} 字</span>
            <span>长句（≥35 字）{pct(m.longShare)}</span>
            <span>短句（≤10 字）{pct(m.shortShare)}</span>
            <span>平均段长 {m.avgPara} 字</span>
            <span>
              {m.chapters} 章 · {m.words.toLocaleString()} 字
            </span>
          </div>
          {notes.length === 0 ? (
            <p className="mt-2 text-small leading-relaxed text-success-ink">
              和「{choice}」对得上：没有需要提醒的地方。
            </p>
          ) : (
            <ul className="mt-2 space-y-2">
              {notes.map((n) => {
                const on = adopted.includes(n.key)
                return (
                  <li key={n.key} className={`rounded-lg border px-3 py-2 text-small leading-relaxed ${on ? 'border-success-line bg-success-bg/50 text-success-ink' : 'border-warn-line bg-warn-bg text-warn-ink'}`}>
                    <p>{n.text}</p>
                    <p className="mt-0.5 text-micro opacity-75">{n.evidence}</p>
                    <div className="mt-1.5 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => toggleAdopt(n.key)}
                        aria-pressed={on}
                        className="inline-flex h-6 items-center rounded-md border border-line bg-paper/70 px-2 text-small text-ink-soft transition-colors hover:border-brand hover:text-brand"
                      >
                        {on ? '✓ 已采纳' : '采纳这条'}
                      </button>
                      {on && <span className="text-small text-ink-soft/85">已记下，按这个方向调整正文</span>}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
          {line && <p className="mt-2 text-micro text-ink-soft/85">方向：{line}</p>}
        </>
      )}
    </Section>
  )
}

function RevisionInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  const checksCfg = useApp((s) => s.checks)
  const setChecks = useApp((s) => s.setChecks)
  const [params, setParams] = useSearchParams()
  const isType = (v: string | null): v is IssueType =>
    v === 'pillar' || v === 'setting' || v === 'alias' || v === 'timeline' || v === 'numeric'
  const [tab, setTabState] = useState<'all' | IssueType>(() =>
    isType(params.get('type')) ? (params.get('type') as IssueType) : 'all',
  )
  /** 当前看哪一类写进地址栏：总览的四行点进来能直接停在那一类 */
  const setTab = (t: 'all' | IssueType) => {
    setTabState(t)
    setParams(t === 'all' ? {} : { type: t }, { replace: true })
  }
  useEffect(() => {
    const hit = isType(params.get('type')) ? (params.get('type') as IssueType) : 'all'
    setTabState((prev) => (prev === hit ? prev : hit))
  }, [params])
  const [showIgnored, setShowIgnored] = useState(false)
  /** 红黄分开看：黄色是候选，条数一多就把红的盖住了 */
  const [level, setLevel] = useState<'all' | 'red' | 'warn'>('all')
  /** 只看本章：从正文页跳来时按 URL 的 index 定位；默认不过滤 */
  const [onlyChapter, setOnlyChapter] = useState<number | ''>('')
  const [checklist, setChecklist] = useState<string[]>(() => readChecklist(projectId))
  /** 忽略理由：点忽略先问一句「为什么不算错」，复盘时能看到 */
  const [reasonFor, setReasonFor] = useState<{ keys: string[]; count: number } | null>(null)
  const [reasonText, setReasonText] = useState('')
  const navigate = useNavigate()

  // 换项目要重读清单，不能把上一本的勾选带过来
  useEffect(() => {
    setChecklist(readChecklist(projectId))
  }, [projectId])

  const chapters = useLiveQuery(() => chaptersOf(projectId), [projectId])
  const characters = useLiveQuery(() => db.characters.where('projectId').equals(projectId).toArray(), [projectId])
  const constraints = useLiveQuery(() => db.constraints.where('projectId').equals(projectId).toArray(), [projectId])
  const numericFacts = useLiveQuery(() => db.numericFacts.where('projectId').equals(projectId).toArray(), [projectId])
  // 境界跨度检查要有力量体系的顺序；没建体系就是空数组，那条检查自动不跑
  const powerSystem = useLiveQuery(() => db.powerSystems.get(projectId), [projectId])
  const dir = useLiveQuery(() => db.direction.get(projectId), [projectId])
  const dismissed = useLiveQuery(() => db.dismissed.where('projectId').equals(projectId).toArray(), [projectId])

  const issues = useMemo(
    () =>
      runChecks({
        chapters: chapters ?? [],
        characters: characters ?? [],
        constraints: constraints ?? [],
        numericFacts: numericFacts ?? [],
        tiers: powerSystem?.tiers ?? [],
        jumpRule: powerSystem?.jumpRule ?? '',
        // 定调检查：方向页五支柱的口径要在正文上兑现；没建方向就整类不跑
        pillars: dir ? pillarValues(dir, null) : undefined,
        config: checksCfg,
      }),
    [chapters, characters, constraints, numericFacts, powerSystem, dir, checksCfg],
  )

  if (!chapters || !characters || !constraints || !numericFacts || !dismissed) {
    return <PageSkeleton stats={4} main="h-64" rows={2} />
  }

  const ignoredKeys = new Set(dismissed.map((d) => d.key))
  const active = issues.filter((i) => !ignoredKeys.has(i.key))
  const ignoredIssues = issues.filter((i) => ignoredKeys.has(i.key))
  const byChapter = onlyChapter === '' ? active : active.filter((i) => i.chapterIndex === onlyChapter)
  const visible = (tab === 'all' ? byChapter : byChapter.filter((i) => i.type === tab))

  const counts = Object.fromEntries(ISSUE_TYPES.map((t) => [t.key, 0])) as Record<IssueType, number>
  for (const i of active) counts[i.type] += 1

  const redAll = active.filter((i) => i.level === 'red').length
  const warnAll = active.length - redAll
  const redVisible = visible.filter((i) => i.level === 'red').length
  const warnVisible = visible.length - redVisible
  const shown = level === 'all' ? visible : visible.filter((i) => i.level === level)
  /** 这里的进度是「噪音清理进度」：机器找出来的，人判断完标掉 */
  const handledPct = issues.length ? ignoredIssues.length / issues.length : 0
  const toggleCheck = (label: string) => {
    setChecklist((prev) => {
      const next = prev.includes(label) ? prev.filter((x) => x !== label) : [...prev, label]
      localStorage.setItem(checklistKey(projectId), JSON.stringify(next))
      return next
    })
  }
  const restoreAll = async () => {
    await db.dismissed.where('projectId').equals(projectId).delete()
    toast(`已恢复 ${ignoredIssues.length} 条`)
  }

  const noDay = chapters.filter((c) => c.storyDay == null).length
  const activeConstraints = constraints.filter((c) => c.enabled && c.abilityKeyword && c.forbidKeyword)
  const hasText = chapters.some((c) => c.content.trim())

  /** 忽略前先问理由：单条、整章都走同一个对话框，理由写进 dismissed.reason */
  const askIgnore = (keys: string[]) => {
    const fresh = keys.filter((k) => !ignoredKeys.has(k))
    if (!fresh.length) return
    setReasonFor({ keys: fresh, count: fresh.length })
    setReasonText('')
  }
  const commitIgnore = async () => {
    if (!reasonFor) return
    const reason = reasonText.trim()
    for (const key of reasonFor.keys) {
      const exists = await db.dismissed.where('[projectId+key]').equals([projectId, key]).count()
      if (!exists) await db.dismissed.add({ projectId, key, createdAt: Date.now(), reason })
    }
    toast(`已忽略 ${reasonFor.count} 条${reason ? '，理由已记下' : ''}，可在「已忽略」里恢复`)
    setReasonFor(null)
    setReasonText('')
  }
  // 跳正文时带上命中词：正文页会把它选中并滚到眼前，不用自己 Ctrl+F
  const goIssue = (i: Issue) => {
    const term = i.hits.find(Boolean)
    navigate(`/manuscript?index=${i.chapterIndex}${term ? `&hit=${encodeURIComponent(term)}` : ''}`)
  }
  /** 一整章的问题一次清掉：三十条一条条点没人受得了；已忽略区随时能恢复 */
  const ignoreMany = (items: Issue[]) => askIgnore(items.map((i) => i.key))
  const restore = async (key: string) => {
    const row = await db.dismissed.where('[projectId+key]').equals([projectId, key]).first()
    if (row?.id) await db.dismissed.delete(row.id)
  }

  return (
    <div className="space-y-4">
      <PageHeader
        step="⑧"
        title="修订 · 一致性校验"
        desc="五类规则化校验：设定越界、称谓混用、时间线倒序、数值冲突，外加一类「定调落地」——方向页五支柱定的口径，正文有没有兑现。机器只负责「找出来并定位到章」，是不是错由你判断 —— 判断完可以标忽略，不会再反复冒出来。"
        actions={
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 text-small text-ink-soft">
            <span>
              待处理 <span className="font-semibold text-ink tabular-nums">{active.length}</span>
            </span>
            <span className="text-danger-ink tabular-nums">· 红 {redAll}</span>
            <span className="text-warn-ink-soft tabular-nums">· 黄 {warnAll}</span>
            <span className="tabular-nums">· 已忽略 {ignoredIssues.length}</span>
          </div>
        }
      />

      {!hasText && (
        <EmptyHint>
          还没有正文，没得校。
          <Link to="/manuscript" className="ml-1 font-medium text-brand underline">
            去⑥正文写点东西
          </Link>
        </EmptyHint>
      )}

      <div className="grid gap-3 grid-cols-5">
        {ISSUE_TYPES.filter((t) => t.card).map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(tab === t.key ? 'all' : t.key)}
            className={`rounded-xl border px-4 py-3 text-left transition-[color,background-color,border-color,box-shadow,transform,opacity] ${
              tab === t.key ? 'border-brand bg-brand/5' : 'border-line bg-surface hover:border-ink-soft/30'
            }`}
          >
            <div className="text-small text-ink-soft">{t.label}</div>
            <div className={`mt-0.5 text-stat font-semibold ${counts[t.key] ? 'text-ink' : 'text-ink-soft/85'}`}>
              {counts[t.key]}
            </div>
          </button>
        ))}
      </div>

      {issues.length > 0 && (
        <div className="rounded-xl border border-line/70 bg-surface px-3 py-2">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-x-3 text-small text-ink-soft">
            <span>
              机器共找出 <b className="text-ink tabular-nums">{issues.length}</b> 条 · 你已标掉{' '}
              <b className="text-ink tabular-nums">{ignoredIssues.length}</b> 条
            </span>
            <span className="tabular-nums">{(handledPct * 100).toFixed(0)}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-line">
            <div className="h-full rounded-full bg-brand" style={{ width: `${handledPct * 100}%` }} />
          </div>
        </div>
      )}

      <Section
        title={tab === 'all' ? '问题清单' : `${TYPE_LABEL[tab]}问题`}
        desc={tab === 'all' ? '按章分组：红色是硬矛盾（时间线倒序），黄色是候选（需人判断）。' : TYPE_DESC[tab]}
        actions={
          <div className="flex items-center gap-2">
            {tab !== 'all' && (
              <Btn variant="ghost" onClick={() => setTab('all')}>
                看全部
              </Btn>
            )}
            {ignoredIssues.length > 0 && (
              <Btn variant="ghost" onClick={() => setShowIgnored((v) => !v)}>
                {showIgnored ? '收起已忽略' : `已忽略 ${ignoredIssues.length}`}
              </Btn>
            )}
          </div>
        }
      >
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  ['all', '全部', visible.length],
                  ['red', '只看红', redVisible],
                  ['warn', '只看黄', warnVisible],
                ] as const
              ).map(([k, label, n]) => (
              <button
                key={k}
                onClick={() => setLevel(k)}
                aria-pressed={level === k}
                className={`rounded-md px-2 py-0.5 text-small tabular-nums transition-colors ${
                  level === k ? 'bg-paper-deep font-medium text-ink' : 'text-ink-soft/85 hover:text-ink'
                }`}
              >
                {label} {n}
              </button>
              ))}
            </div>
            <label className="flex items-center gap-1.5 text-small text-ink-soft">
              章节
              <Select
                compact
                value={onlyChapter}
                onChange={(e) => setOnlyChapter(e.target.value === '' ? '' : Number(e.target.value))}
                aria-label="只看本章"
              >
                <option value="">全部章节</option>
                {chapters.map((c) => (
                  <option key={c.id} value={c.index}>第 {c.index} 章</option>
                ))}
              </Select>
            </label>
          </div>
          {shown.length === 0 ? (
            <div className="rounded-lg border border-dashed border-line px-4 py-8 text-center text-small leading-relaxed text-ink-soft">
              {visible.length === 0
                ? active.length === 0
                  ? '这一类没有问题。'
                  : '这一类已清空，切到「看全部」看看其他类型。'
                : level === 'red'
                  ? '没有硬矛盾了，剩下的都是要你自己判的黄色候选。'
                  : '这一类没有黄色候选。'}
            </div>
          ) : (
            groupByChapter(shown).map(([chapterIndex, items]) => (
              <div key={chapterIndex} className="space-y-2">
                <div className="flex items-center justify-between gap-2 border-b border-line/70 pb-1">
                  <div className="flex flex-wrap items-baseline gap-x-1.5 text-small font-medium text-ink-soft">
                    <span>
                      第 {chapterIndex} 章 · {items.length} 条
                    </span>
                    {items.filter((x) => x.level === 'red').length > 0 && (
                      <span className="text-small text-danger-ink tabular-nums">
                        红 {items.filter((x) => x.level === 'red').length}
                      </span>
                    )}
                    {items.filter((x) => x.level !== 'red').length > 0 && (
                      <span className="text-small text-warn-ink-soft tabular-nums">
                        黄 {items.filter((x) => x.level !== 'red').length}
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2.5">
                    {items.length > 1 && (
                      <button
                        onClick={() => ignoreMany(items)}
                        title={`这一章 ${items.length} 条一起忽略，之后在「已忽略」里能恢复`}
                        className="text-small text-ink-soft/85 underline decoration-line underline-offset-2 hover:text-ink"
                      >
                        全部忽略
                      </button>
                    )}
                    <Link
                      to={`/manuscript?index=${chapterIndex}`}
                      className="text-small text-brand underline decoration-brand/30 underline-offset-2"
                    >
                      打开这一章
                    </Link>
                  </div>
                </div>
                {items.map((i) => (
                  <IssueCard
                    key={i.key}
                    issue={i}
                    onIgnore={() => askIgnore([i.key])}
                    onGo={() => goIssue(i)}
                  />
                ))}
              </div>
            ))
          )}
        </div>

        {showIgnored && ignoredIssues.length > 0 && (
          <div className="mt-4 space-y-2 border-t border-line pt-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-small font-medium text-ink-soft">已忽略（可以恢复）</div>
              <ConfirmButton
                onConfirm={restoreAll}
                confirmText="再点一次全部恢复"
                className="text-small text-ink-soft/85 underline decoration-line underline-offset-2 hover:text-ink"
              >
                全部恢复
              </ConfirmButton>
            </div>
            {ignoredIssues.map((i) => (
              <div key={i.key} className="flex items-center justify-between gap-2">
                <IssueCard
                  issue={i}
                  ignored
                  ignoreReason={dismissed.find((d) => d.key === i.key)?.reason}
                />
                <Btn className="shrink-0" onClick={() => restore(i.key)}>
                  恢复
                </Btn>
              </div>
            ))}
          </div>
        )}
      </Section>

      <StyleReport chapters={chapters} />

      {dir?.style && (
        <StyleCompare
          choice={dir.style}
          line={[dir.pov, dir.structure, dir.tone].filter(Boolean).join(' · ')}
          chapters={chapters}
          projectId={projectId}
        />
      )}

      <Section title="校验配置" desc="哪一类没生效，这里会直接说。">
        <div className="grid gap-4 grid-cols-2">
          <div className="space-y-1.5 rounded-lg border border-line bg-paper/50 p-3">
            <div className="flex items-center justify-between">
              <span className="text-small font-medium">设定越界</span>
              <Badge tone={activeConstraints.length ? 'brand' : 'warn'}>
                {activeConstraints.length} 条约束生效
              </Badge>
            </div>
            <p className="text-small leading-relaxed text-ink-soft">
              约束词典里 {constraints.length} 条，其中 {activeConstraints.length} 条填全了关键词才参与校验。
            </p>
            <Link to="/setting" className="text-small font-medium text-brand underline">
              去③设定 → 约束词典
            </Link>
          </div>

          <div className="space-y-1.5 rounded-lg border border-line bg-paper/50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <span className="text-small font-medium">称谓</span>
              <div className="flex items-center gap-1.5">
                <span className="text-small whitespace-nowrap text-ink-soft">同章超过</span>
                <Input
                  type="number"
                  aria-label="同章称谓种类报警阈值"
                  className="w-12 px-1.5 py-0.5 text-small"
                  value={checksCfg.aliasForms}
                  onChange={(e) => setChecks({ aliasForms: Number(e.target.value) || 1 })}
                />
                <span className="text-small whitespace-nowrap text-ink-soft">种称呼报警</span>
              </div>
            </div>
            <p className="text-small leading-relaxed text-ink-soft">
              依赖人物库里的「别名 / 称呼」字段，读的是 {characters.length} 个人物。
            </p>
            <Link to="/setting" className="text-small font-medium text-brand underline">
              去③设定 → 人物
            </Link>
          </div>

          <div className="space-y-1.5 rounded-lg border border-line bg-paper/50 p-3">
            <div className="flex items-center justify-between">
              <span className="text-small font-medium">时间线</span>
              <Badge tone={noDay < chapters.length ? 'brand' : 'warn'}>
                {chapters.length - noDay} / {chapters.length} 章已标天数
              </Badge>
            </div>
            <p className="text-small leading-relaxed text-ink-soft">
              {noDay
                ? `还有 ${noDay} 章没填「故事天」，这些章不参与时间线校验。`
                : '每章都标了故事天数，倒序会被抓出来。'}
            </p>
            <Link to="/chapters" className="text-small font-medium text-brand underline">
              去⑤细纲 → 故事天列
            </Link>
          </div>

          <div className="space-y-1.5 rounded-lg border border-line bg-paper/50 p-3">
            <div className="flex items-center justify-between">
              <span className="text-small font-medium">数值</span>
              <Badge tone={numericFacts.length ? 'brand' : 'warn'}>{numericFacts.length} 条登记</Badge>
            </div>
            <p className="text-small leading-relaxed text-ink-soft">
              只比对登记过的名词附近的数字，不做全书乱抓，避免噪音。
            </p>
            <Link to="/setting" className="text-small font-medium text-brand underline">
              去③设定 → 数值表
            </Link>
          </div>
        </div>
      </Section>

      <Section title="全本修订清单" desc="这六条没法自动判，只能一条条勾。">
        <Checklist done={checklist} onToggle={toggleCheck} />
      </Section>

      <NextStepBar
        step="⑧ 修订"
        to="/overview"
        nextLabel="总览"
        items={[
          { label: '硬矛盾清零（红）', ok: redAll === 0 },
          { label: '四类校验都有配置', ok: activeConstraints.length > 0 && characters.length > 0 && noDay === 0 && numericFacts.length > 0 },
          { label: '六条修订清单勾完', ok: checklist.length === CHECKLIST.length },
          { label: '待处理清空', ok: active.length === 0 },
        ]}
        note="修订没有「做完」，只有「这一版能发」。回总览看整体，别在这一页无限打磨。"
      />

      {reasonFor && (
        <Dialog onClose={() => setReasonFor(null)} label="忽略理由" panelClassName="w-full max-w-md">
          <div className="p-5">
            <div className="text-h3 font-semibold text-ink">
              {reasonFor.count > 1 ? `忽略这 ${reasonFor.count} 条` : '忽略这一条'}
            </div>
            <p className="mt-1.5 text-small leading-relaxed text-ink-soft">
              写一句为什么不算错。复盘时你在「已忽略」里能看到自己当初的判断；不写也行。
            </p>
            <label className="mt-4 block text-small text-ink-soft" htmlFor="ignore-reason">
              忽略理由（可留空）
            </label>
            <textarea
              id="ignore-reason"
              value={reasonText}
              onChange={(e) => setReasonText(e.target.value)}
              rows={3}
              autoFocus
              placeholder="例：这是角色有意的自称变化，不是笔误"
              className="mt-1 w-full rounded-md border border-line bg-paper px-2.5 py-1.5 text-small text-ink outline-none focus:border-brand"
            />
            <div className="mt-4 flex justify-end gap-2">
              <Btn variant="ghost" onClick={() => setReasonFor(null)}>取消</Btn>
              <Btn onClick={() => void commitIgnore()}>确认忽略</Btn>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  )
}

export function RevisionPage(): ReactNode {
  return (
    <RequireProject>
      <RevisionInner />
    </RequireProject>
  )
}

