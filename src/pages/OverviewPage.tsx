import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import type { ChapterRow, ForeshadowRow } from '../db/types'
import { RequireProject } from '../components/RequireProject'
import { RelationGraph } from '../components/RelationGraph'
import { PageSkeleton, Badge, Btn, Card, EmptyHint, ProgressRing, StatCard } from '../components/ui'
import { useApp } from '../store/app'
import { countWords } from '../lib/rules'
import { runChecks } from '../lib/checks'
import { capacity, opsStats } from '../lib/ops'
import { directionProgress, directionIssues } from '../lib/direction'
import { relationCoverage } from '../lib/relations'

/**
 * 总览：一本书的工作台。
 * 卡片顺序按「作者每天真正会看的顺序」排：先看总量，再看这周该写什么，
 * 然后是会被这些数字影响到的东西（伏笔、人物、校验、排期）。
 */
function OverviewInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  const checksCfg = useApp((s) => s.checks)
  const opsCfg = useApp((s) => s.ops)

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
    ] = await Promise.all([
      db.projects.get(projectId),
      db.chapters.where('projectId').equals(projectId).toArray(),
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
    }
  }, [projectId])

  const view = useMemo(() => {
    if (!data || !data.project) return null
    const { project, chapters, characters, relations, foreshadows, volumes } = data
    const sorted = [...chapters].sort((a, b) => a.index - b.index)
    const written = sorted.reduce((s, c) => s + countWords(c.content), 0)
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
    const issues = runChecks({
      chapters: sorted,
      characters,
      constraints: data.constraints,
      numericFacts: data.numericFacts,
      config: checksCfg,
    }).filter((i) => !data.dismissed.some((d) => d.key === i.key))

    const maxIndex = sorted.length ? sorted[sorted.length - 1].index : 0
    const openForeshadows: ForeshadowRow[] = foreshadows
      .filter((f) => !f.resolved)
      .sort((a, b) => (a.planChapter ?? 9999) - (b.planChapter ?? 9999))
    const overdue = openForeshadows.filter((f) => f.planChapter != null && f.planChapter <= maxIndex)

    const nextChapter: ChapterRow | undefined =
      withText.length === sorted.length
        ? undefined
        : sorted.find((c) => countWords(c.content) === 0)

    const dir = directionProgress(data.direction)
    const dirIssues = directionIssues(data.direction, project, sorted, characters)
    const cov = relationCoverage(characters, relations)
    const tl = [...data.timeline].sort((a, b) => a.order - b.order || (a.when || '').localeCompare(b.when || ''))

    // 下一步：把「现在最该补的那一件事」排在最前，最多三条
    const todos: { text: string; to: string; tone: 'warn' | 'brand' | 'neutral' }[] = []
    if (overdue.length) {
      todos.push({ text: `${overdue.length} 条伏笔已经过了回收章`, to: '/foreshadows', tone: 'warn' })
    }
    if (issues.length) {
      todos.push({ text: `${issues.length} 条一致性待确认`, to: '/revision', tone: 'warn' })
    }
    if (dir.done < dir.total || dirIssues.length) {
      todos.push({ text: `创作方向 ${dir.done}/${dir.total}，先定死视角和爽点`, to: '/direction', tone: 'warn' })
    }
    if (!sorted.length) {
      todos.push({ text: '还没有细纲，先排前 10 章', to: '/chapters', tone: 'neutral' })
    } else if (nextChapter) {
      todos.push({ text: `第 ${nextChapter.index} 章还没正文`, to: '/manuscript', tone: 'brand' })
    }
    if (characters.length && cov.linked < cov.total) {
      todos.push({ text: `${cov.total - cov.linked} 个人物还没连关系`, to: '/setting', tone: 'neutral' })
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
      issues,
      openForeshadows,
      overdue,
      nextChapter,
      dir,
      cov,
      todos: todos.slice(0, 3),
      volumes,
      timeline: tl,
      retentionCount: data.retention.length,
    }
  }, [data, checksCfg, opsCfg])

  if (!view) return <PageSkeleton stats={4} main="h-56" rows={2} />
  const { project } = view
  const ringPct = view.sorted.length ? (view.withText.length / view.sorted.length) * 100 : 0

  return (
    <div className="space-y-4">
      {/* 主视觉：书名 + 一句话 + 题材标签 */}
      <section className="relative overflow-hidden rounded-2xl border border-line/70 bg-[linear-gradient(120deg,#0f6b62_0%,#0a4f48_45%,#123f3a_100%)] px-6 py-5 text-white shadow-[0_16px_40px_-28px_rgba(10,79,72,0.8)]">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-[0.18] [background-image:radial-gradient(circle_at_78%_18%,#fff_0%,transparent_45%),radial-gradient(circle_at_92%_78%,#9fe3d8_0%,transparent_38%)]"
        />
        <div className="relative flex items-start justify-between gap-3">
          {/* flex-1 basis-0：右侧那块是位置固定的统计，左边宽度必须由「剩下多少」决定，
              否则父级 flex-wrap 会拿 h1 的 max-content 去判换行，把统计整块挤到书名下面。 */}
          <div className="min-w-0 flex-1 basis-0">
            <div className="text-[11px] tracking-[0.18em] text-white/70">创作工作台</div>
            <h1 className="mt-1 font-serif text-[30px] leading-tight">
              {project.title || '未命名作品'}
            </h1>
            <p className="mt-1.5 max-w-2xl text-[11.5px] leading-relaxed text-white/75">
              {project.pitch || project.topicLine || '还没写卖点。① 选题里那句「谁 + 困境 + 手段 + 回报」值得先写出来。'}
            </p>
          </div>
          {/* 主信息在前、日期归到第二行并写清是「截至」：原来日期单占一行顶在最上面，
              既没有语义，又把统计挤到 h1 的腰线上，看着像文件头。 */}
          <div className="shrink-0 text-right">
            <div className="text-[11px] tabular-nums text-white/75">
              {view.sorted.length} 章细纲 · {view.planned} 章规划
            </div>
            <div className="mt-1 text-[10.5px] tabular-nums text-white/50">
              {view.volumes.length} 卷 · 截至{' '}
              {new Date().toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })}
            </div>
          </div>
        </div>
        <div className="relative mt-3 flex flex-wrap gap-1.5">
          {[project.genreGroup, ...project.subGenres, project.channel, ...project.tags].filter(Boolean).map((t) => (
            <span key={t} className="rounded-md bg-white/12 px-2 py-0.5 text-[10.5px] text-white/85 ring-1 ring-inset ring-white/12">
              {t}
            </span>
          ))}
        </div>
      </section>

      {/* 四个数 */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard
          label="有正文的章"
          value={view.withText.length}
          unit={`/ ${view.sorted.length} 章`}
          hint={`累计 ${view.written.toLocaleString()} 字`}
        />
        <StatCard label="已定稿" value={view.done.length} unit="章" hint={view.done.length ? '定稿后仍可继续改' : '还没标过定稿'} tone="neutral" />
        <StatCard
          label="均章字数"
          value={view.withText.length ? Math.round(view.written / view.withText.length).toLocaleString() : 0}
          unit="字"
          hint={`目标 ${project.chapterWords.toLocaleString()} 字/章`}
          tone="neutral"
        />
        <StatCard
          label="伏笔待回收"
          value={view.openForeshadows.length}
          unit="条"
          hint={view.overdue.length ? `${view.overdue.length} 条已过回收章` : '没有逾期'}
          tone={view.overdue.length ? 'danger' : 'brand'}
        />
      </div>

      {/* 进度 + 下一步 */}
      <div className="grid gap-3 lg:grid-cols-12">
        <Card title="创作总览" desc="字数进度按整本目标算，写完的章按本卷口径折。" className="lg:col-span-7">
          <div className="flex items-center gap-5">
            <ProgressRing pct={ringPct}>
              <div className="text-center">
                <div className="font-serif text-[17px] leading-none text-ink">{Math.round(ringPct)}%</div>
                <div className="mt-0.5 text-[10px] text-ink-soft">已写正文</div>
              </div>
            </ProgressRing>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium leading-snug">
                {view.withText.length ? `${view.withText.length} 章已有正文，还差 ${view.sorted.length - view.withText.length} 章` : '正文还没开始'}
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-ink-soft">
                全书 {view.written.toLocaleString()} / {project.targetWords.toLocaleString()} 字 ·
                按日更 {project.dailyWords.toLocaleString()} 字，预计 {view.cap.finishDate} 完本
              </p>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-line">
                <div
                  className="bar-grow h-full min-w-[2px] rounded-full bg-brand"
                  style={{ width: `${Math.min(100, view.cap.progress * 100)}%` }}
                />
              </div>
              <div className="mt-1 flex justify-between text-[10px] text-ink-soft/85">
                <span>整本 {(view.cap.progress * 100).toFixed(2)}%</span>
                <span>缺口 {view.cap.gap.toLocaleString()} 字</span>
              </div>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2 border-t border-line pt-3 text-center">
            <div>
              <div className="font-serif text-base">{Math.round(view.ops.last7AvgWords).toLocaleString()}</div>
              <div className="text-[10px] text-ink-soft">近 7 日日均字</div>
            </div>
            <div>
              <div className="font-serif text-base">{view.cap.stockDays}</div>
              <div className="text-[10px] text-ink-soft">存稿能撑天数</div>
            </div>
            <div>
              <div className={`font-serif text-base ${view.ops.planGapPct != null && view.ops.planGapPct < 0 ? 'text-amber-700' : ''}`}>
                {view.ops.planGapPct == null ? '—' : `${view.ops.planGapPct > 0 ? '+' : ''}${Math.round(view.ops.planGapPct)}%`}
              </div>
              <div className="text-[10px] text-ink-soft">实际 vs 计划日更</div>
            </div>
          </div>
        </Card>

        <Card
          title="下一步"
          desc="按红灯优先排的，不用自己想起来。"
          className="lg:col-span-5"
          accent="warn"
          actions={
            view.nextChapter ? (
              <Link to="/manuscript">
                <Btn variant="primary" className="px-2.5 py-1 text-[11px]">
                  去写第 {view.nextChapter.index} 章
                </Btn>
              </Link>
            ) : undefined
          }
        >
          <ul className="space-y-2">
            {view.todos.map((t) => (
              <li key={t.text}>
                <Link
                  to={t.to}
                  className="flex items-start gap-2 rounded-lg px-2 py-1.5 text-[11.5px] leading-relaxed transition-[color,background-color,border-color,box-shadow,transform,opacity] hover-row"
                >
                  <span
                    className={`mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full ${
                      t.tone === 'warn' ? 'bg-amber-500' : t.tone === 'brand' ? 'bg-brand' : 'bg-ink-soft/40'
                    }`}
                  />
                  <span className="min-w-0 text-ink-soft">{t.text}</span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-3 text-[10.5px] text-ink-soft">
            <div>方向完成度 {view.dir.done}/{view.dir.total}</div>
            <div>人物连线 {view.cov.linked}/{view.cov.total}</div>
            <div>追读记录 {view.retentionCount} 章</div>
            <div>一致性待办 {view.issues.length} 条</div>
          </div>
        </Card>
      </div>

      {/* 谱系 + 伏笔 */}
      <div className="grid gap-3 lg:grid-cols-12">
        <Card
          title="人物谱系"
          desc="谁和谁是什么关系，按关系类型连线；连不上的那个人就是后期会丢的人。"
          className="lg:col-span-7"
          actions={
            <Link to="/characters">
              <Btn className="px-2.5 py-1 text-[11px]">打开人物谱系</Btn>
            </Link>
          }
        >
          <RelationGraph characters={data!.characters} relations={data!.relations} height={300} />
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
        </Card>
      </div>

      {/* 年表：写正文时最常回来查「这件事到底多少年前」，所以给一整行横向铺开 */}
      <Card
        title="架空年表"
        desc="按发生顺序排的历史节点。每条的重点是最后那栏「波及到现在什么」。"
        actions={
          <Link to="/setting?tab=年表">
            <Btn className="px-2.5 py-1 text-[11px]">打开年表</Btn>
          </Link>
        }
      >
        {view.timeline.length === 0 ? (
          <EmptyHint>
            还没有历史节点。二十年前那场变故、上一任管事怎么死的，都该在这里有日子。
          </EmptyHint>
        ) : (
          <ol className="flex gap-2.5 overflow-x-auto pb-1 thin-scroll">
            {view.timeline.slice(0, 8).map((t) => (
              <li
                key={t.id}
                className="min-w-[176px] max-w-[248px] flex-1 rounded-xl border border-line/80 bg-paper/70 px-3 py-2"
              >
                <div className="text-[10px] tabular-nums text-ink-soft/85">
                  {t.when || `第 ${t.order} 条`}
                </div>
                <div className="mt-0.5 truncate text-[12px] font-medium">{t.name || '未命名'}</div>
                <p className="mt-1 line-clamp-2 text-[10.5px] leading-relaxed text-ink-soft">
                  {t.effect || t.detail || '还没写波及到现在什么'}
                </p>
              </li>
            ))}
          </ol>
        )}
      </Card>

      {/* 校验 + 排期 */}
      <div className="grid gap-3 lg:grid-cols-12">
        <Card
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
              const n = view.issues.filter((i) => i.type === type).length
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

        <Card title="连载排期" desc="按现在的日更产能，下一章和完本日期。" className="lg:col-span-5">
          <div className="rounded-xl bg-paper px-3.5 py-3">
            <div className="text-[10.5px] text-ink-soft">下一章</div>
            <div className="mt-0.5 font-serif text-[17px] leading-snug">
              {view.nextChapter ? `第 ${view.nextChapter.index} 章 · ${view.nextChapter.title || '未命名'}` : '细纲里的章都写完了'}
            </div>
            {view.nextChapter?.goal ? (
              <p className="mt-1 line-clamp-2 text-[10.5px] leading-relaxed text-ink-soft">{view.nextChapter.goal}</p>
            ) : null}
          </div>
          <dl className="mt-3 space-y-1.5 text-[11px]">
            <div className="flex justify-between">
              <dt className="text-ink-soft">预计完本</dt>
              <dd className="font-medium">{view.cap.finishDate}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ink-soft">还需写作日</dt>
              <dd className="font-medium">{view.cap.workDays.toLocaleString()} 天</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ink-soft">存稿风险</dt>
              <dd>
                <Badge tone={view.cap.risk === 'ok' ? 'brand' : view.cap.risk === 'warn' ? 'warn' : 'danger'}>
                  {view.cap.risk === 'ok' ? '有缓冲' : view.cap.risk === 'warn' ? '缓冲不足' : '写一章更一章'}
                </Badge>
              </dd>
            </div>
          </dl>
          <Link to="/ops" className="mt-3 block">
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
