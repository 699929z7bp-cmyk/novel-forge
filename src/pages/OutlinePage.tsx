import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { toast } from '../lib/toast'
import { db, now } from '../db/db'
import { chaptersOf, projectById } from '../db/queries'
import type { FieldDef } from '../components/EntityList'
import { EntityList } from '../components/EntityList'
import { RequireProject } from '../components/RequireProject'
import { Badge, EmptyHint, PageHeader, Section } from '../components/ui'
import { NextStepBar } from '../components/NextStepBar'
import { DirectionRuler } from '../components/DirectionRuler'
import { useApp } from '../store/app'
import { volumeLint } from '../lib/volumes'
import { structureAdvice } from '../lib/directionBrief'

const volumeFields: FieldDef[] = [
  { key: 'index', label: '卷号', type: 'number' },
  { key: 'title', label: '卷名', type: 'text' },
  { key: 'fromChapter', label: '起始章', type: 'number', placeholder: '如 1' },
  { key: 'toChapter', label: '结束章', type: 'number', placeholder: '如 30' },
  { key: 'goal', label: '卷目标', type: 'textarea', wide: true },
  { key: 'conflict', label: '卷内主要冲突', type: 'textarea', wide: true },
  { key: 'climax', label: '卷末高潮', type: 'textarea', wide: true },
  { key: 'hook', label: '卷末钩子（引向下一卷）', type: 'textarea', wide: true },
]

const wan = (n: number) => (n >= 10000 ? `${Math.round(n / 10000)} 万` : `${n}`)

function OutlineInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  const t = now()

  const project = useLiveQuery(() => projectById(projectId), [projectId])
  const volumes = useLiveQuery(() => db.volumes.where('projectId').equals(projectId).toArray(), [projectId])
  const chapters = useLiveQuery(() => chaptersOf(projectId), [projectId])
  const dir = useLiveQuery(() => db.direction.get(projectId), [projectId])

  /* 伏笔已经单独成页了，这里只报一个数、给一个入口 */
  const fs = useLiveQuery(
    () => db.foreshadows.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  const openFs = (fs ?? []).filter((f) => !f.resolved).length

  if (!project || !volumes || !chapters) return <div className="h-40 animate-pulse rounded-xl bg-paper-deep" />

  const sorted = [...volumes].sort((a, b) => a.index - b.index)
  const chapterWords = project.chapterWords > 0 ? project.chapterWords : 2000
  const issues = volumeLint(sorted, chapters, { targetWords: project.targetWords, chapterWords })

  const ranged = sorted.filter((v) => v.fromChapter != null && v.toChapter != null)
  const plannedWords = ranged.reduce((s, v) => s + (Number(v.toChapter) - Number(v.fromChapter) + 1) * chapterWords, 0)
  const plannedChapters = ranged.reduce((s, v) => s + (Number(v.toChapter) - Number(v.fromChapter) + 1), 0)
  const fourOf = (v: (typeof sorted)[number]) =>
    [v.goal, v.conflict, v.climax, v.hook].filter((x) => (x ?? '').trim()).length
  const fourDone = sorted.length > 0 && sorted.every((v) => fourOf(v) === 4)

  const writtenIn = (from: number, to: number) =>
    chapters.filter((c) => c.index >= from && c.index <= to && (c.content ?? '').trim()).length

  const suggest = Math.max(2, Math.min(8, Math.round((project.targetWords > 0 ? project.targetWords : 600000) / 200000)))
  /** 结构不同，卷内节奏不同：群像多线要交汇，单元剧要收束，这里按方向页的选择给建议 */
  const advice = structureAdvice(dir)

  const seedVolumes = async () => {
    const t0 = now()
    await db.volumes.bulkAdd(
      Array.from({ length: suggest }, (_, i) => ({
        projectId,
        index: i + 1,
        title: '',
        goal: '',
        conflict: '',
        climax: '',
        hook: '',
        fromChapter: null,
        toChapter: null,
        createdAt: t0,
        updatedAt: t0,
      })),
    )
    toast(`建了 ${suggest} 卷，按每卷 20 万字估的；章范围等细纲拆完再标`)
  }

  return (
    <div className="space-y-4">
      <PageHeader
        step="④"
        title="大纲"
        desc="长篇按分卷写，每卷四件事：卷目标 / 卷内冲突 / 卷末高潮 / 卷末钩子。伏笔有自己的簿子 —— 只写在脑子里的伏笔，60 万字时自己都会忘。"
        actions={
          <div className="flex items-center gap-1.5">
            <Badge>{sorted.length} 卷</Badge>
            {plannedChapters > 0 && <Badge tone="muted">{plannedChapters} 章 · 约 {wan(plannedWords)}字</Badge>}
          </div>
        }
      />

      <DirectionRuler projectId={projectId} note="分卷要按结构来" />

      {advice && (
        <section className="rounded-xl border border-line/70 bg-surface/60 px-3.5 py-3">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-xs font-medium text-ink">按「{advice.structure}」排卷</span>
            <span className="text-xs leading-relaxed text-ink-soft/85">{advice.headline}</span>
          </div>
          <ul className="mt-1.5 space-y-1 text-xs leading-[1.7] text-ink/85">
            {advice.points.map((p) => (
              <li key={p} className="flex gap-1.5">
                <span className="shrink-0 text-ink-soft/85">·</span>
                <span className="min-w-0">{p}</span>
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-xs text-ink-soft/85">
            现在 {sorted.length} 卷 · 单卷 15–30 万字 · 四件事（目标 / 冲突 / 高潮 / 钩子）缺一件，分卷体检会报
          </p>
        </section>
      )}

      <Section
        title="分卷体检"
        desc="机器只查数得出来的事：章范围有没有重叠、空档，卷的字量配比，四件事写全没有。"
        actions={sorted.length === 0 ? undefined : (<span className="text-xs text-ink-soft">{issues.filter((i) => i.level === 'red').length} 红 · {issues.filter((i) => i.level === 'yellow').length} 黄</span>)}
      >
        {sorted.length === 0 ? (
          <EmptyHint>还没有卷。先按目标字数把卷数定下来，再往里填四件事。</EmptyHint>
        ) : issues.length === 0 ? (
          <div className="rounded-lg border border-brand/25 bg-brand/[0.05] px-3 py-2 text-xs leading-relaxed text-ink-soft">
            没有发现结构问题：章范围接得上，卷的字量在合理区间，四件事也都写了。
          </div>
        ) : (
          <div className="space-y-2">
            {issues.map((i) => (
              <div
                key={i.key}
                className={`rounded-lg border px-3 py-2 text-xs leading-relaxed ${
                  i.level === 'red' ? 'border-danger-line bg-danger-bg text-danger-ink-strong' : 'border-warn-line bg-warn-bg text-warn-ink'
                }`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={i.level === 'red' ? 'danger' : 'warn'}>{i.level === 'red' ? '矛盾' : '注意'}</Badge>
                  <span className="font-medium">{i.title}</span>
                </div>
                <p className="mt-1 opacity-80">{i.detail}</p>
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section title="分卷大纲" desc="每卷 15–30 万字，卷末必须有大高潮。填了「起始章 / 结束章」之后，导出就能按卷拆文件。">
        {ranged.length > 0 && (
          <div className="mb-3">
            <div className="mb-1.5 flex items-center justify-between text-xs text-ink-soft">
              <span>章量配比（按章数等比例）</span>
              <span>合计 {plannedChapters} 章 · 约 {wan(plannedWords)} 字</span>
            </div>
            <div className="flex h-8 overflow-hidden rounded-lg border border-line">
              {ranged.map((v) => {
                const n = Number(v.toChapter) - Number(v.fromChapter) + 1
                const wrote = writtenIn(Number(v.fromChapter), Number(v.toChapter))
                return (
                  <div
                    key={v.id}
                    style={{ flex: `${Math.max(n, 1)} 1 0%` }}
                    title={`第 ${v.index} 卷 · 第 ${v.fromChapter}–${v.toChapter} 章 · ${n} 章 · 已写 ${wrote} 章`}
                    className="flex min-w-0 flex-col items-center justify-center border-r border-line bg-brand/8 px-1 text-xs leading-tight text-ink-soft last:border-r-0 hover:bg-brand/14"
                  >
                    <span className="truncate font-medium text-ink">第 {v.index} 卷</span>
                    <span className="truncate">
                      {n} 章{wrote > 0 ? ` · 写 ${wrote}` : ''}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {sorted.length === 0 && (
          <button
            onClick={seedVolumes}
            className="mb-3 flex w-full items-center justify-between gap-3 rounded-xl border border-dashed border-line bg-surface px-3.5 py-2.5 text-left transition hover:border-brand/45"
          >
            <span className="min-w-0">
              <span className="block text-xs font-medium text-ink">按目标字数先建 {suggest} 卷</span>
              <span className="mt-0.5 block text-xs text-ink-soft">
                目标 {wan(project.targetWords)}字，按每卷 20 万字估；四件事和章范围都空着，慢慢填
              </span>
            </span>
            <span className="shrink-0 text-xs text-brand">建 {suggest} 卷 →</span>
          </button>
        )}

        <EntityList
          table={db.volumes}
          projectId={projectId}
          fields={volumeFields}
          titleKey="title"
          addLabel="加一卷"
          makeDefault={(rows) => ({
            projectId,
            index: rows.length + 1,
            title: '',
            goal: '',
            conflict: '',
            climax: '',
            hook: '',
            fromChapter: null,
            toChapter: null,
            createdAt: t,
            updatedAt: t,
          })}
          badge={(d) => {
            const filled = fourOf(d as (typeof sorted)[number])
            return (
              <>
                <Badge>
                  第 {d.index} 卷
                  {d.fromChapter && d.toChapter ? ` · ${d.fromChapter}–${d.toChapter} 章` : ' · 没标章范围'}
                </Badge>
                <Badge tone={filled === 4 ? 'brand' : 'warn'}>四件 {filled}/4</Badge>
              </>
            )
          }}
          empty="先定卷数与每卷目标。三幕式只适合短篇，长篇用分卷。"
        />
      </Section>

      <Section
        title="伏笔"
        desc="埋点、计划回收章、回收思路都在伏笔簿里记；计划回收章过了还没收的会标红。"
      >
        <Link
          to="/foreshadows"
          className="flex items-center justify-between gap-3 rounded-xl border border-line/80 bg-surface px-3.5 py-3 transition-[border-color,background-color] hover:border-brand/45 hover:bg-paper/60"
        >
          <span className="min-w-0">
            <span className="block text-body font-medium text-ink">
              {openFs ? `${openFs} 条还等着回收` : fs?.length ? '全收干净了' : '还没埋过伏笔'}
            </span>
            <span className="mt-0.5 block text-xs leading-relaxed text-ink-soft">
              {fs?.length
                ? `共 ${fs.length} 条 · 点开看埋在哪、打算在哪收`
                : '每 10 万字至少一个转折，每个转折提前埋 3 处'}
            </span>
          </span>
          <span className="shrink-0 text-xs font-medium text-brand">去伏笔簿 →</span>
        </Link>
      </Section>

      <NextStepBar
        step="④ 大纲"
        items={[
          { label: '分卷', ok: sorted.length > 0 },
          { label: '每卷四件事', ok: fourDone },
          { label: '章范围', ok: ranged.length > 0 },
          { label: '章范围不打架', ok: !issues.some((i) => i.level === 'red') },
        ]}
        to="/chapters"
        nextLabel="⑤ 细纲"
        note="卷和伏笔定完就能拆章。大纲不求细，求方向不漂 —— 逐章落点在细纲里做。"
      />
    </div>
  )
}

export function OutlinePage() {
  return (
    <RequireProject>
      <OutlineInner />
    </RequireProject>
  )
}

