import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useSearchParams } from 'react-router-dom'
import { toast } from '../lib/toast'
import { db, now } from '../db/db'
import { isDone, statusAfterPublish } from '../lib/chapterStatusValue'
import { chaptersOf, projectById } from '../db/queries'
import { RequireProject } from '../components/RequireProject'
import { PageSkeleton, Badge, Btn, EmptyHint, Field, Input, PageHeader, Section, Textarea, TableBox, THead, Th } from '../components/ui'
import { NextStepBar } from '../components/NextStepBar'
import { useDraft } from '../hooks/useDraft'
import { useApp } from '../store/app'
import { countWords } from '../lib/rules'
import {
  capacity,
  dailyPlans,
  fmtDate,
  opsStats,
  requiredDaily,
  retentionStats,
  todayStr,
  planStatus,
  type RetentionStats,
} from '../lib/ops'

const TABS = [
  { key: 'capacity', label: '产能测算' },
  { key: 'retention', label: '追读曲线' },
  { key: 'daily', label: '更新台账' },
  { key: 'schedule', label: '发布排期' },
] as const
type TabKey = (typeof TABS)[number]['key']

const cell =
  'w-full rounded-md border border-line/45 bg-transparent px-1.5 py-1 text-small outline-none transition-[color,background-color,border-color,box-shadow,transform,opacity] hover:border-ink-soft/40 focus:border-brand focus:bg-surface'

const fmt = (n: number) => n.toLocaleString('zh-CN')

function pct(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return '—'
  return `${n >= 0 ? '+' : ''}${(n * 100).toFixed(1)}%`
}

function Stat({ label, value, sub, tone, minor }: { label: string; value: string; sub?: string; tone?: 'danger' | 'warn' | 'brand'; minor?: boolean }) {
  const color =
    tone === 'danger' ? 'text-danger-ink' : tone === 'warn' ? 'text-warn-ink-soft' : tone === 'brand' ? 'text-brand' : 'text-ink'
  // 第43项：minor = 次要指标条，弱化到一行内，不与主卡抢视觉
  if (minor) {
    return (
      <div className="flex min-w-0 items-baseline gap-1.5 rounded-lg bg-paper/60 px-2.5 py-1.5 text-small">
        <span className="shrink-0 text-ink-soft/85">{label}</span>
        <b className={`truncate font-semibold tabular-nums ${color}`} title={value}>{value}</b>
        {sub && <span className="truncate text-ink-soft/85" title={sub}>· {sub}</span>}
      </div>
    )
  }
  return (
    <div className="rounded-xl border border-line bg-surface px-3 py-2.5">
      <div className="text-small text-ink-soft">{label}</div>
      <div className={`mt-0.5 text-stat font-semibold ${color}`}>{value}</div>
      {sub && <div className="mt-0.5 text-small text-ink-soft/85">{sub}</div>}
    </div>
  )
}

function OpsInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  const cfg = useApp((s) => s.ops)
  const setOps = useApp((s) => s.setOps)
  const [params] = useSearchParams()
  const jumpDate = params.get('date')
  /** 顶栏「今日 N 字」跳来：直接落到更新台账，不让人再找第二层 */
  const focusToday = params.get('focus') === 'today'
  const [tab, setTab] = useState<TabKey>(jumpDate || focusToday ? 'daily' : 'capacity')
  const jumpRef = useRef<HTMLTableRowElement | null>(null)
  const todayRef = useRef<HTMLDivElement | null>(null)
  const [importing, setImporting] = useState<'' | 'retention' | 'daily'>('')
  const [importText, setImportText] = useState('')
  const [deadline, setDeadline] = useState('')
  const [planChapter, setPlanChapter] = useState('')
  const [planDate, setPlanDate] = useState(todayStr())
  const [planNote, setPlanNote] = useState('')

  const project = useLiveQuery(() => projectById(projectId), [projectId])
  const chapters = useLiveQuery(() => chaptersOf(projectId), [projectId])
  const retentions = useLiveQuery(
    () => db.retention.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  const dailyRows = useLiveQuery(
    () => db.opsDaily.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  const publishPlans = useLiveQuery(
    () => db.publishPlans.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  const { draft: proj } = useDraft(project, (p) =>
    db.projects.update(projectId, { ...p, updatedAt: Date.now() }),
  )

  const written = useMemo(() => (chapters ?? []).reduce((a, c) => a + countWords(c.content), 0), [chapters])
  const published = useMemo(
    () => (chapters ?? []).filter((c) => isDone(c.status)).reduce((a, c) => a + countWords(c.content), 0),
    [chapters],
  )

  const cap = useMemo(
    () =>
      proj
        ? capacity({
            targetWords: proj.targetWords,
            dailyWords: proj.dailyWords,
            written,
            stockWords: Math.max(proj.stockWords ?? 0, written - published),
            restDays: proj.restDays ?? 0,
            bufferDays: cfg.bufferDays,
          })
        : null,
    [proj, written, published, cfg.bufferDays],
  )
  const plans = useMemo(
    () =>
      proj
        ? dailyPlans({
            targetWords: proj.targetWords,
            dailyWords: proj.dailyWords,
            written,
            stockWords: Math.max(proj.stockWords ?? 0, written - published),
            restDays: proj.restDays ?? 0,
            bufferDays: cfg.bufferDays,
          })
        : [],
    [proj, written, published, cfg.bufferDays],
  )
  const rt = useMemo(() => retentionStats(retentions ?? [], cfg.cliffPct), [retentions, cfg.cliffPct])
  const ops = useMemo(() => opsStats(dailyRows ?? [], proj?.dailyWords ?? 0), [dailyRows, proj?.dailyWords])
  // 从总览打卡格带 ?date= 跳来：落到更新台账页并滚到当天那一行
  useEffect(() => {
    if (jumpDate) jumpRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    if (focusToday) todayRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [jumpDate, focusToday, dailyRows, tab])

  /** 台账里的真实日均：产能测算再准，也得拿现实校验一遍 */
  const actualDaily = ops.days > 0 ? Math.round(ops.avgWords) : 0
  const capReal = useMemo(
    () =>
      proj && actualDaily > 0
        ? capacity({
            targetWords: proj.targetWords,
            dailyWords: actualDaily,
            written,
            stockWords: Math.max(proj.stockWords ?? 0, written - published),
            restDays: proj.restDays ?? 0,
            bufferDays: cfg.bufferDays,
          })
        : null,
    [proj, actualDaily, written, published, cfg.bufferDays],
  )
  /** 按实际产能算出的完本日，比计划晚几天（负数是早） */
  const realDelay =
    capReal && cap
      ? Math.round(
          (new Date(`${capReal.finishDate}T00:00:00`).getTime() -
            new Date(`${cap.finishDate}T00:00:00`).getTime()) /
            86400000,
        )
      : 0
  const totalFav = (dailyRows ?? []).reduce((a, r) => a + r.favorites, 0)
  /** 追读基准是「章号最小的那一章」，不是「先录进来的那一章」：补录第 1 章后基准要跟着挪 */
  const firstNo = rt.points.length ? Math.min(...rt.points.map((p) => p.chapterNo)) : null
  /** 近 14 天日更，缺的那天按 0 补，不然柱子会挤成一片 */
  const last14 = useMemo(() => {
    const rows = dailyRows ?? []
    const map = new Map(rows.map((r) => [r.date, r.words]))
    const end = rows.map((r) => r.date).sort().pop() ?? todayStr()
    const base = new Date(`${end}T00:00:00`).getTime()
    return Array.from({ length: 14 }, (_, i) => {
      const d = fmtDate(new Date(base - (13 - i) * 86400000))
      return { date: d, words: map.get(d) ?? 0 }
    })
  }, [dailyRows])

  if (!project || !proj || !chapters || !retentions || !dailyRows || !publishPlans) {
    return <PageSkeleton stats={4} main="h-64" rows={2} />
  }
  // 日更没设（0/负数）：不推算日期，也不拿 1 字/天凑一个假日期
  if (!cap) {
    return (
      <div className="space-y-4">
        <PageHeader step="⑦" title="连载运营" desc="这一页靠日更字数推算完本日期。日更没设，先立个日更再来看。" />
        <div className="rounded-xl border border-line/70 bg-surface px-4 py-8 text-center text-small leading-relaxed text-ink-soft">
          这个项目还没设日更字数，算不出完本日期。
          <br />
          <Link to="/setup" className="mt-2 inline-block text-brand underline">
            去立项页设置日更
          </Link>
        </div>
      </div>
    )
  }

  const needDaily = deadline && cap ? requiredDaily(cap.gap, deadline, proj.restDays ?? 0) : null
  // 柱子以「计划日更」和「真实最高的一天」里大的那个为满格
  const barMax = Math.max(proj.dailyWords, ...last14.map((d) => d.words), 1)

  const addRetention = async () => {
    const maxNo = retentions.reduce((a, r) => Math.max(a, r.chapterNo), 0)
    await db.retention.add({
      projectId,
      chapterNo: maxNo + 1,
      reads: 0,
      note: '',
      createdAt: now(),
      updatedAt: now(),
    })
  }

  const runRetentionImport = async () => {
    const lines = importText.split('\n').map((l) => l.trim()).filter(Boolean)
    let ok = 0
    for (const line of lines) {
      const parts = line.split(/[\s|,，\t]+/).filter(Boolean)
      const chapterNo = Number(parts[0])
      const reads = Number(parts[1])
      if (!Number.isFinite(chapterNo) || !Number.isFinite(reads)) continue
      const exist = retentions.find((r) => r.chapterNo === chapterNo)
      if (exist) await db.retention.update(exist.id!, { reads, updatedAt: now() })
      else
        await db.retention.add({
          projectId,
          chapterNo,
          reads,
          note: '',
          createdAt: now(),
          updatedAt: now(),
        })
      ok++
    }
    setImportText('')
    setImporting('')
    if (!ok) toast('没有解析到有效行。格式：章号 追读（一行一章）', 'error')
  }

  const addDaily = async () => {
    const last = dailyRows.map((r) => r.date).sort().pop()
    const date = last ? fmtDate(new Date(new Date(`${last}T00:00:00`).getTime() + 86400000)) : todayStr()
    await db.opsDaily.add({
      projectId,
      date,
      words: 0,
      reads: 0,
      favorites: 0,
      income: 0,
      note: '',
      createdAt: now(),
      updatedAt: now(),
    })
  }

  const runDailyImport = async () => {
    const lines = importText.split('\n').map((l) => l.trim()).filter(Boolean)
    let ok = 0
    for (const line of lines) {
      const p = line.split(/[\s|,，\t]+/).filter(Boolean)
      const date = p[0]
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) continue
      const row = {
        words: Number(p[1]) || 0,
        reads: Number(p[2]) || 0,
        favorites: Number(p[3]) || 0,
        income: Number(p[4]) || 0,
      }
      const exist = dailyRows.find((r) => r.date === date)
      if (exist) await db.opsDaily.update(exist.id!, { ...row, updatedAt: now() })
      else
        await db.opsDaily.add({
          projectId,
          date,
          ...row,
          note: '',
          createdAt: now(),
          updatedAt: now(),
        })
      ok++
    }
    setImportText('')
    setImporting('')
    if (!ok) toast('没有解析到有效行。格式：2026-12-01 6000 1200 80 45', 'error')
  }
  const addPlan = async () => {
    const chapterNo = Number(planChapter)
    if (!Number.isFinite(chapterNo) || chapterNo <= 0) {
      toast('填一个有效的章号', 'error')
      return
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(planDate)) {
      toast('选一个发布日期', 'error')
      return
    }
    await db.publishPlans.add({
      projectId,
      chapterNo,
      date: planDate,
      note: planNote.trim(),
      published: false,
      createdAt: now(),
      updatedAt: now(),
    })
    setPlanChapter('')
    setPlanNote('')
    toast('已排进发布表')
  }

  // 勾「已发布」：排期行标记 + 对应章状态联动到「已发布」。
  // 取消勾选不回退章状态（发布是既成事实，别让误取消打回去）。
  const togglePublish = async (id: number, chapterNo: number, next: boolean) => {
    await db.publishPlans.update(id, { published: next, updatedAt: now() })
    if (!next) return
    const ch = (chapters ?? []).find((c) => c.index === chapterNo)
    if (ch) await db.chapters.update(ch.id!, { status: statusAfterPublish(ch.status), updatedAt: now() })
  }

  return (
    <div className="space-y-4">
      <PageHeader
        step="⑦"
        title="连载运营"
        desc="这一页只算两件事：按现在的产能什么时候能完本，以及追读在哪一章掉的。两个数都能算，不能猜——所以录入比分析重要。"
      />

      {/* 连载状态：三个页签都看得见，切页不失忆 */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-line/70 bg-surface px-3 py-2 text-small text-ink-soft">
        <span>
          已写 <b className="text-ink tabular-nums">{fmt(written)}</b> 字{proj.targetWords ? ` / ${fmt(proj.targetWords)} 字` : ' · 目标未设'}
        </span>
        <span>
          进度 <b className="text-ink tabular-nums">{(cap.progress * 100).toFixed(2)}%</b>
        </span>
        <span>
          目标 <b className="text-ink tabular-nums">{proj.targetWords ? `${fmt(proj.targetWords)} 字` : '未设'}</b>
        </span>
        {ops.days > 0 && (
          <span className="ml-auto">
            实际日均 <b className="text-ink tabular-nums">{fmt(actualDaily)}</b> · 计划 {fmt(proj.dailyWords)} ·{' '}
            <b className={ops.planGapPct !== null && ops.planGapPct < -0.2 ? 'text-danger-ink' : 'text-ink'}>
              {pct(ops.planGapPct)}
            </b>
          </span>
        )}
      </div>

      <div className="grid grid-cols-4 gap-1 rounded-xl border border-line/70 bg-surface p-1">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`min-h-7 rounded-lg px-3 py-1.5 text-small transition-[color,background-color,border-color,box-shadow,transform,opacity] ${
              tab === t.key ? 'bg-brand/8 font-medium text-brand' : 'text-ink-soft hover-row'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'capacity' && (
        <div className="space-y-4">
          {/* 第43项：2 张主卡 + 次要指标条 */}
          <div className="grid grid-cols-2 gap-3">
            <Stat label="预计完本" value={cap.finishDate} sub={`含每周休 ${proj.restDays ?? 0} 天，共 ${cap.calendarDays} 天`} tone="brand" />
            <Stat
              label="存稿能撑"
              value={`${cap.stockDays} 天`}
              sub={`存稿 ${fmt(cap.stockWords)} 字，安全线 ${cfg.bufferDays} 天`}
              tone={cap.risk === 'danger' ? 'danger' : cap.risk === 'warn' ? 'warn' : undefined}
            />
          </div>
          <div className="grid gap-1.5 grid-cols-2">
            <Stat minor
              label="已写 / 目标"
              value={proj.targetWords ? `${fmt(written)} / ${fmt(proj.targetWords)}` : fmt(written)}
              sub={proj.targetWords ? `完成 ${(cap.progress * 100).toFixed(2)}%` : '目标未设'}
            />
            <Stat minor label="还差" value={`${fmt(cap.gap)} 字`} sub={`按日更 ${fmt(proj.dailyWords)} 需 ${cap.workDays} 个写作日`} />
          </div>

          {/* 第45项：风险提示统一「结论 + 依据 + 建议动作」三段 */}
          <div className={`rounded-lg border px-3 py-2.5 text-small leading-relaxed ${
            cap.risk === 'danger'
              ? 'border-danger-line bg-danger-bg text-danger-ink-strong'
              : cap.risk === 'warn'
                ? 'border-warn-line bg-warn-bg text-warn-ink'
                : 'border-brand/25 bg-brand/8 text-brand'
          }`}>
            <div className="flex flex-wrap gap-x-3 gap-y-0.5">
              <span><b>结论</b> · {cap.risk === 'danger' ? '断更风险高' : cap.risk === 'warn' ? '存稿偏低' : '产能安全'}</span>
              <span className="opacity-90"><b>依据</b> · 存稿 {cap.stockDays} 天 / 安全线 {cfg.bufferDays} 天</span>
            </div>
            <div className="mt-0.5">
              <b>建议</b> · {cap.risk === 'danger'
                ? '先攒够几天存稿再承诺日更；断一天就可能掉一批追读。'
                : cap.risk === 'warn'
                  ? `攒到 ${cfg.bufferDays} 天再考虑加更，别把存稿当常态。`
                  : cap.stockDays > 30
                    ? '存稿够厚，但别用它掩盖产能不足；盯住实际日均。'
                    : '维持当前节奏，继续观察实际日均。'}
            </div>
          </div>

          {capReal && actualDaily > 0 && Math.abs(realDelay) >= 2 && (
            <div className="rounded-lg border border-warn-line bg-warn-bg px-3 py-2 text-small leading-relaxed text-warn-ink">
              台账实际日均 <b>{fmt(actualDaily)}</b> 字，计划 {fmt(proj.dailyWords)} 字，偏差 {pct(ops.planGapPct)}。按实际产能算，
              完本会推到 <b>{capReal.finishDate}</b>（{realDelay > 0 ? `晚 ${realDelay} 天` : `早 ${-realDelay} 天`}）。
              {realDelay > 0 && ' 差这么多，要么把日更承诺降到真实水平，要么先把日均提上来。'}
            </div>
          )}

          <Section
            title="产能参数"
            desc="日更、单章、休息天数在 ① 选题里定，这里只读；存稿安全线是这台机器的偏好，可以在这儿改。"
          >
            <div className="grid gap-3 grid-cols-2">
              <div className="rounded-lg border border-line bg-paper/40 px-3 py-2">
                <div className="text-small text-ink-soft">日更字数</div>
                <div className="mt-0.5 text-stat font-semibold tabular-nums text-ink">{fmt(proj.dailyWords)} 字 / 天</div>
              </div>
              <div className="rounded-lg border border-line bg-paper/40 px-3 py-2">
                <div className="text-small text-ink-soft">单章目标</div>
                <div className="mt-0.5 text-stat font-semibold tabular-nums text-ink">{fmt(proj.chapterWords)} 字</div>
              </div>
              <div className="rounded-lg border border-line bg-paper/40 px-3 py-2">
                <div className="text-small text-ink-soft">每周休息</div>
                <div className="mt-0.5 text-stat font-semibold tabular-nums text-ink">{proj.restDays ?? 0} 天</div>
              </div>
              <Field label="存稿安全线（天）" hint="低于这个天数，上面的存稿卡就报警">
                <Input
                  type="number"
                  value={cfg.bufferDays}
                  onChange={(e) => setOps({ bufferDays: Math.max(0, Number(e.target.value) || 0) })}
                />
              </Field>
            </div>
            <div className="mt-3 flex flex-wrap items-end justify-between gap-2 border-t border-line/60 pt-3">
              <div className="flex flex-wrap items-end gap-3">
                <Field label="想在某个日期完本">
                  <Input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className="max-w-[11rem]" />
                </Field>
                <div className="pb-2 text-small">
                  {needDaily === null ? (
                    <span className="text-ink-soft">选一个未来日期，反推需要日更多少。</span>
                  ) : (
                    <span>
                      需要日更 <b className="text-brand tabular-nums">{fmt(needDaily)}</b> 字
                      {needDaily > proj.dailyWords ? (
                        <span className="ml-2 text-danger-ink">
                          比现在的 {fmt(proj.dailyWords)} 高 {fmt(needDaily - proj.dailyWords)}，这个日期撑不住。
                        </span>
                      ) : (
                        <span className="ml-2 text-brand">
                          当前计划够用，还能空出 {fmt(proj.dailyWords - needDaily)} 字/天。
                        </span>
                      )}
                    </span>
                  )}
                </div>
              </div>
              <Link to="/setup" className="pb-2 text-small text-brand underline underline-offset-2">
                去 ① 选题改日更 / 单章 / 休息 →
              </Link>
            </div>
            <div className="mt-3">
              <div className="mb-1 flex justify-between text-small text-ink-soft">
                <span>{fmt(written)} 字</span>
                <span>{proj.targetWords ? `${fmt(proj.targetWords)} 字` : '未设目标'}</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-line">
                <div className="h-full min-w-[2px] rounded-full bg-brand" style={{ width: `${cap.progress * 100}%` }} />
              </div>
            </div>
          </Section>


          <Section title="不同日更档位的完本日期" desc="用来选一个能长期维持的档位。档位不是越高越好，撑不住就是断更。">
            <TableBox minWidth={520}>
                <THead>
                  <tr>
                    <Th>日更</Th>
                    <Th>每周产出</Th>
                    <Th>预计完本</Th>
                    <Th>对比当前</Th>
                  </tr>
                </THead>
                <tbody>
                  {plans.map((p) => {
                    const current = p.daily === proj.dailyWords
                    const diff = Math.round(
                      (new Date(`${p.finishDate}T00:00:00`).getTime() - new Date(`${cap.finishDate}T00:00:00`).getTime()) /
                        86400000,
                    )
                    return (
                      <tr key={p.daily} className={`border-b border-line/50 ${current ? 'bg-brand/8' : ''}`}>
                        <td className="px-2 py-2 text-small">
                          {fmt(p.daily)}
                          {current && (
                            <span className="ml-2">
                              <Badge tone="brand">当前</Badge>
                            </span>
                          )}
                          {!current && actualDaily > 0 && p.daily === actualDaily && (
                            <span className="ml-2">
                              <Badge tone="warn">实际</Badge>
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2 text-small text-ink-soft">{fmt(p.perWeek)} 字</td>
                        <td className="px-2 py-2 text-small">{p.finishDate}</td>
                        <td className={`px-2 py-2 text-small ${diff < 0 ? 'text-brand' : diff > 0 ? 'text-danger-ink' : 'text-ink-soft'}`}>
                          {diff === 0 ? '—' : `${diff > 0 ? '晚' : '早'} ${Math.abs(diff)} 天`}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
            </TableBox>
          </Section>
        </div>
      )}

      {tab === 'retention' && (
        <div className="space-y-4">
          {/* 第43项：2 张主卡 + 次要指标条 */}
          <div className="grid grid-cols-2 gap-3">
            <Stat
              label="完读率"
              value={rt.readThrough === null ? '—' : `${(rt.readThrough * 100).toFixed(1)}%`}
              sub="末章 / 首章"
              tone={rt.readThrough !== null && rt.readThrough < 0.5 ? 'danger' : undefined}
            />
            <Stat
              label="断崖"
              value={`${rt.cliffs.length} 章`}
              sub={`单章跌幅 ≥ ${cfg.cliffPct}%`}
              tone={rt.cliffs.length ? 'danger' : undefined}
            />
          </div>
          <div className="grid gap-1.5 grid-cols-2">
            <Stat minor label="录入章数" value={`${rt.count}`} sub={`全书 ${chapters.length} 章`} />
            <Stat minor label="首章追读" value={fmt(rt.first)} sub="基准线" />
          </div>

          <Section
            title="追读曲线"
            desc="横轴章号，纵轴 24 小时追读。红点是被判定为断崖的章。"
            actions={
              <div className="flex items-center gap-2">
                <span className="whitespace-nowrap text-small text-ink-soft">断崖阈值</span>
                <Input
                  type="number"
                  className="w-16 px-1.5 py-1 text-small"
                  value={cfg.cliffPct}
                  onChange={(e) => setOps({ cliffPct: Math.max(1, Number(e.target.value) || 1) })}
                />
                <span className="text-small text-ink-soft">%</span>
              </div>
            }
          >
            <RetentionChart stats={rt} />

            {rt.cliffs.length > 0 && (
              <div className="mt-3 space-y-2">
                {rt.cliffs.map((c) => (
                  <div key={c.chapterNo} className="flex flex-wrap items-center gap-2 rounded-lg border border-danger-line bg-danger-bg px-3 py-2 text-small text-danger-ink-strong">
                    <Badge tone="danger">断崖</Badge>
                    <span className="font-medium">第 {c.chapterNo} 章掉了 {(Math.abs(c.changePct ?? 0) * 100).toFixed(0)}%</span>
                    <span className="text-danger-ink-strong/80">
                      {(() => {
                        const i = rt.points.findIndex((p) => p.chapterNo === c.chapterNo)
                        const prev = i > 0 ? rt.points[i - 1] : null
                        // 首章没有「上一章」：别拿 0 当上一章追读，那是假数据
                        return prev ? `${fmt(prev.reads)} → ${fmt(c.reads)}` : `首章 ${fmt(c.reads)}`
                      })()}
                    </span>
                    <a href={`#/manuscript?index=${c.chapterNo}`} className="ml-auto text-danger-ink underline decoration-danger-line-strong underline-offset-2">
                      去第 {c.chapterNo} 章 →
                    </a>
                  </div>
                ))}
                <p className="text-small leading-relaxed text-ink-soft/85">
                  断崖通常不是那一章写得差，而是前一章的钩子没接住。先看上一章的章末。
                </p>
              </div>
            )}
          </Section>

          <Section
            title="录入追读"
            desc="一章一行。平台后台的「章节追读」直接抄，或整理成「章号 追读」批量粘贴。"
            actions={
              <div className="flex gap-2">
                <Btn onClick={() => setImporting(importing === 'retention' ? '' : 'retention')}>批量粘贴</Btn>
                <Btn variant="primary" onClick={addRetention}>
                  + 加一章
                </Btn>
              </div>
            }
          >
            {importing === 'retention' && (
              <div className="mb-3">
                <Textarea
                  rows={5}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder={'1 1240\n2 1180\n3 1090'}
                  className="font-mono text-small"
                />
                <div className="mt-2 flex justify-end gap-2">
                  <Btn variant="ghost" onClick={() => setImporting('')}>
                    取消
                  </Btn>
                  <Btn variant="primary" onClick={runRetentionImport}>
                    导入
                  </Btn>
                </div>
              </div>
            )}
            {retentions.length === 0 ? (
              <EmptyHint>还没有追读数据。开书前 10 章的追读最能说明问题，别等到 50 章再补。</EmptyHint>
            ) : (
              <TableBox minWidth={520}>
                  <THead>
                    <tr>
                      <Th className="w-16">章号</Th>
                      <Th className="w-24">24h 追读</Th>
                      <Th className="w-20">环比</Th>
                      <Th className="w-16">占首章</Th>
                      <Th>备注</Th>
                      <Th className="w-6"></Th>
                    </tr>
                  </THead>
                  <tbody>
                    {[...retentions]
                      .sort((a, b) => a.chapterNo - b.chapterNo)
                      .map((r) => {
                        const point = rt.points.find((p) => p.chapterNo === r.chapterNo)
                        const keep = rt.first > 0 ? r.reads / rt.first : 0
                        return (
                          <tr key={r.id} className="border-b border-line/50">
                            <td className="px-1">
                              <input
                                type="number"
                                className={cell}
                                defaultValue={r.chapterNo}
                                onBlur={(e) =>
                                  db.retention.update(r.id!, { chapterNo: Number(e.target.value) || 0, updatedAt: now() })
                                }
                              />
                            </td>
                            <td className="px-1">
                              <input
                                type="number"
                                className={`${cell} font-medium`}
                                defaultValue={r.reads || ''}
                                onBlur={(e) =>
                                  db.retention.update(r.id!, { reads: Number(e.target.value) || 0, updatedAt: now() })
                                }
                              />
                            </td>
                            <td className={`px-2 text-small ${point?.cliff ? 'text-danger-ink' : 'text-ink-soft'}`}>
                              {pct(point?.changePct ?? null)}
                            </td>
                            <td className="px-2 text-small tabular-nums">
                              {firstNo === r.chapterNo ? (
                                <span className="text-ink-soft/85">基准</span>
                              ) : rt.first > 0 ? (
                                <span
                                  className={
                                    keep < 0.5 ? 'text-danger-ink' : keep < 0.7 ? 'text-warn-ink-soft' : 'text-ink-soft'
                                  }
                                >
                                  {(keep * 100).toFixed(0)}%
                                </span>
                              ) : (
                                <span className="text-ink-soft/85">—</span>
                              )}
                            </td>
                            <td className="px-1">
                              <input
                                className={cell}
                                defaultValue={r.note}
                                placeholder="这一章改了什么"
                                onBlur={(e) => db.retention.update(r.id!, { note: e.target.value, updatedAt: now() })}
                              />
                            </td>
                            <td className="px-1">
                              <button
                                onClick={async () => {
                                  const { id, ...rest } = r
                                  await db.retention.delete(id!)
                                  toast(`已删第 ${r.chapterNo} 章追读`, 'info', {
                                    label: '撤销',
                                    run: () => void db.retention.add({ ...rest, createdAt: now(), updatedAt: now() }),
                                  })
                                }}
                                className="inline-flex h-6 items-center rounded-md px-1.5 text-small text-ink-soft/85 transition-colors hover:bg-danger-bg hover:text-danger-ink"
                              >
                                ×
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                  </tbody>
              </TableBox>
            )}
          </Section>
        </div>
      )}

      {tab === 'daily' && (
        <div className="space-y-4">
          <div ref={focusToday ? todayRef : undefined} className="scroll-mt-4" aria-hidden />
          {/* 第43项：2 张主卡 + 次要指标条 */}
          <div className="grid grid-cols-2 gap-3">
            <Stat
              label="日均字数"
              value={fmt(Math.round(ops.avgWords))}
              sub={`中位数 ${fmt(Math.round(ops.medianWords))}，计划 ${fmt(proj.dailyWords)}`}
              tone={ops.planGapPct !== null && ops.planGapPct < -0.2 ? 'danger' : 'brand'}
            />
            <Stat label="累计收入" value={`${ops.totalIncome.toFixed(2)} 元`} sub={`共 ${fmt(ops.totalWords)} 字`} />
          </div>
          {/* 合同台账是独立一页，入口只在这里：运营页算产能与追读，钱的事在那边记 */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-line/70 bg-paper/60 px-3 py-2 text-small leading-relaxed text-ink-soft">
            <span>保底、千字价、分成与版权到期日，记在合同台账里 —— 这里的收入只是把它按天汇总。</span>
            <Link to="/contracts" className="inline-flex min-h-7 items-center font-medium text-brand hover:underline">
              去记一条合同 →
            </Link>
          </div>

          <div className="grid gap-1.5 grid-cols-2">
            <Stat minor label="记录天数" value={`${ops.days} 天`} sub={`连续更新 ${ops.streak} 天`} />
            <Stat minor label="近 7 日均追读" value={fmt(Math.round(ops.last7AvgReads))} sub={`近 7 日均更 ${fmt(Math.round(ops.last7AvgWords))} 字`} />
          </div>

          {ops.planGapPct !== null && ops.days > 0 && (
            <div
              className={`rounded-lg border px-3 py-2 text-small leading-relaxed ${
                ops.planGapPct < -0.2
                  ? 'border-danger-line bg-danger-bg text-danger-ink-strong'
                  : ops.planGapPct > 0.2
                    ? 'border-warn-line bg-warn-bg text-warn-ink'
                    : 'border-brand/25 bg-brand/8 text-brand'
              }`}
            >
              实际日均 {fmt(Math.round(ops.avgWords))} 字，计划 {fmt(proj.dailyWords)} 字，偏差 {pct(ops.planGapPct)}。
              {ops.planGapPct < -0.2 && ' 产能测算里的完本日期要按实际值重算，别信计划值。'}
              {ops.planGapPct > 0.2 && ' 长期超计划输出容易崩，回头看存稿还能撑几天。'}
            </div>
          )}

          {ops.planGapPct !== null && ops.days === 0 && (
            <div className="rounded-lg border border-line bg-paper px-3 py-2 text-small leading-relaxed text-ink-soft">
              还没有台账记录 —— 记上几天，这里才会告诉你实际日均和计划日更差多少。
            </div>
          )}

          <Section
            title="更新台账"
            desc="一天一行。这一页是产能测算的现实校验：计划日更和真实日更差多少，这里最清楚。"
            actions={
              <div className="flex gap-2">
                <Btn onClick={() => setImporting(importing === 'daily' ? '' : 'daily')}>批量粘贴</Btn>
                <Btn variant="primary" onClick={addDaily}>
                  + 记一天
                </Btn>
              </div>
            }
          >
            {importing === 'daily' && (
              <div className="mb-3">
                <Textarea
                  rows={5}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder={'2026-12-01 6000 1240 80 45\n2026-12-02 5800 1190 62 41'}
                  className="font-mono text-small"
                />
                <div className="mt-2 flex justify-end gap-2">
                  <Btn variant="ghost" onClick={() => setImporting('')}>
                    取消
                  </Btn>
                  <Btn variant="primary" onClick={runDailyImport}>
                    导入
                  </Btn>
                </div>
              </div>
            )}
            {dailyRows.length > 0 && (
              <div className="mb-3 rounded-lg border border-line bg-paper/40 p-2.5">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-3 text-small text-ink-soft">
                  <span>近 14 天日更</span>
                  <span>
                    绿 = 达标 · 黄 = 欠账 · 灰 = 空 · 虚线 = 计划 {fmt(proj.dailyWords)} 字
                  </span>
                </div>
                <div className="relative flex h-16 items-end gap-1">
                  <div
                    className="pointer-events-none absolute inset-x-0 border-t border-dashed border-brand/45"
                    style={{ bottom: `${Math.min(100, (proj.dailyWords / barMax) * 100)}%` }}
                  />
                  {last14.map((d) => (
                    <div key={d.date} className="flex-1" title={`${d.date} · ${fmt(d.words)} 字`}>
                      <div
                        className={`w-full rounded-t ${
                          d.words === 0
                            ? 'bg-line'
                            : d.words >= proj.dailyWords
                              ? 'bg-brand'
                              : 'bg-warn-ink-soft'
                        }`}
                        style={{ height: `${Math.max(2, (d.words / barMax) * 64)}px` }}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
            {dailyRows.length === 0 ? (
              <EmptyHint>还没有台账。开书第一周就开始记，否则断更那天你算不出自己掉了多少。</EmptyHint>
            ) : (
              <TableBox minWidth={520}>
                  <THead>
                    <tr>
                      <Th className="w-28">日期</Th>
                      <Th className="w-20">字数</Th>
                      <Th className="w-20">追读</Th>
                      <Th className="w-20">新增收藏</Th>
                      <Th className="w-20">收入（元）</Th>
                      <Th className="w-20">vs 计划</Th>
                      <Th className="w-6"></Th>
                    </tr>
                  </THead>
                  <tbody>
                    {[...dailyRows]
                      .sort((a, b) => b.date.localeCompare(a.date))
                      .map((r) => {
                        const dev = proj.dailyWords ? r.words / proj.dailyWords - 1 : null
                        return (
                          <tr
                            key={r.id}
                            ref={r.date === jumpDate ? jumpRef : undefined}
                            data-date={r.date}
                            className={`border-b border-line/50 ${r.date === jumpDate ? 'bg-brand/8' : ''}`}
                          >
                            <td className="px-1">
                              <input
                                type="date"
                                className={cell}
                                value={r.date}
                                onChange={(e) => db.opsDaily.update(r.id!, { date: e.target.value, updatedAt: now() })}
                              />
                            </td>
                            <td className="px-1">
                              <input
                                type="number"
                                className={`${cell} font-medium`}
                                defaultValue={r.words || ''}
                                onBlur={(e) => db.opsDaily.update(r.id!, { words: Number(e.target.value) || 0, updatedAt: now() })}
                              />
                            </td>
                            <td className="px-1">
                              <input
                                type="number"
                                className={cell}
                                defaultValue={r.reads || ''}
                                onBlur={(e) => db.opsDaily.update(r.id!, { reads: Number(e.target.value) || 0, updatedAt: now() })}
                              />
                            </td>
                            <td className="px-1">
                              <input
                                type="number"
                                className={cell}
                                defaultValue={r.favorites || ''}
                                onBlur={(e) =>
                                  db.opsDaily.update(r.id!, { favorites: Number(e.target.value) || 0, updatedAt: now() })
                                }
                              />
                            </td>
                            <td className="px-1">
                              <input
                                type="number"
                                step="0.01"
                                className={cell}
                                defaultValue={r.income || ''}
                                onBlur={(e) => db.opsDaily.update(r.id!, { income: Number(e.target.value) || 0, updatedAt: now() })}
                              />
                            </td>
                            <td className={`px-2 text-small ${dev !== null && dev < -0.2 ? 'text-danger-ink' : 'text-ink-soft'}`}>
                              {pct(dev)}
                            </td>
                            <td className="px-1">
                              <button
                                onClick={async () => {
                                  const { id, ...rest } = r
                                  await db.opsDaily.delete(id!)
                                  toast(`已删 ${r.date} 这一天的记录`, 'info', {
                                    label: '撤销',
                                    run: () => void db.opsDaily.add({ ...rest, createdAt: now(), updatedAt: now() }),
                                  })
                                }}
                                className="inline-flex h-6 items-center rounded-md px-1.5 text-small text-ink-soft/85 transition-colors hover:bg-danger-bg hover:text-danger-ink"
                              >
                                ×
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-line bg-paper/60 text-small text-ink-soft">
                      <td className="px-2 py-2">合计 {ops.days} 天</td>
                      <td className="px-2 py-2 font-medium text-ink tabular-nums">{fmt(ops.totalWords)}</td>
                      <td className="px-2 py-2">—</td>
                      <td className="px-2 py-2 tabular-nums">{fmt(totalFav)}</td>
                      <td className="px-2 py-2 tabular-nums">{ops.totalIncome.toFixed(2)}</td>
                      <td className="px-2 py-2 tabular-nums">{pct(ops.planGapPct)}</td>
                      <td />
                    </tr>
                  </tfoot>
              </TableBox>
            )}
          </Section>


        </div>
      )}

      {tab === 'schedule' && (
        <Section
          title="发布排期"
          desc="安排哪天发布哪一章。过了计划日还没勾选「已发布」的，会自动标红提醒。"
        >
          {/* 第45项：排期表单独立成卡，与下方表格明确分组 */}
          <div className="panel mb-3 p-4">
            <div className="mb-2 text-small font-medium text-ink">新增一期排期</div>
            <div className="grid gap-2 grid-cols-[110px_150px_1fr_auto]">
              <Field label="章号">
                <Input type="number" value={planChapter} onChange={(e) => setPlanChapter(e.target.value)} placeholder="例：12" />
              </Field>
              <Field label="计划日期">
                <Input type="date" value={planDate} onChange={(e) => setPlanDate(e.target.value)} />
              </Field>
              <Field label="备注">
                <Input value={planNote} onChange={(e) => setPlanNote(e.target.value)} placeholder="预热 / 书单 / 断更说明" />
              </Field>
              <div className="flex items-end">
                <Btn variant="primary" onClick={() => void addPlan()}>+ 排一期</Btn>
              </div>
            </div>
          </div>
          {publishPlans.length === 0 ? (
            <EmptyHint>还没有发布排期。先把要发的章和日期排上，断更和预热都能提前看见。</EmptyHint>
          ) : (
            <TableBox minWidth={520}>
              <THead>
                <tr>
                  <Th className="w-20">章号</Th>
                  <Th className="w-28">计划日期</Th>
                  <Th>备注</Th>
                  <Th className="w-24">状态</Th>
                  <Th className="w-20">已发布</Th>
                  <Th className="w-6"></Th>
                </tr>
              </THead>
              <tbody>
                {[...publishPlans]
                  .sort((a, b) => a.date.localeCompare(b.date) || a.chapterNo - b.chapterNo)
                  .map((r) => {
                    const st = planStatus({ published: r.published, date: r.date })
                    return (
                      <tr key={r.id} className="border-b border-line/50">
                        <td className="px-1 tabular-nums">第 {r.chapterNo} 章</td>
                        <td className="px-1">{r.date}</td>
                        <td className="px-1 text-ink-soft">{r.note || '—'}</td>
                        <td className="px-1"><Badge tone={st.tone}>{st.label}</Badge></td>
                        <td className="px-1">
                          <input
                            type="checkbox"
                            checked={r.published}
                            onChange={() => void togglePublish(r.id!, r.chapterNo, !r.published)}
                          />
                        </td>
                        <td className="px-1">
                          <button
                            onClick={async () => {
                              const { id, ...rest } = r
                              await db.publishPlans.delete(id!)
                              toast(`已删第 ${r.chapterNo} 章的排期`, 'info', {
                                label: '撤销',
                                run: () => void db.publishPlans.add({ ...rest, createdAt: now(), updatedAt: now() }),
                              })
                            }}
                            className="inline-flex h-6 items-center rounded-md px-1.5 text-small text-ink-soft/85 transition-colors hover:bg-danger-bg hover:text-danger-ink"
                          >
                            ×
                          </button>
                        </td>
                      </tr>
                    )
                  })}
              </tbody>
            </TableBox>
          )}
        </Section>
      )}
      <NextStepBar
        step="⑦ 运营"
        to="/revision"
        nextLabel="⑧ 修订"
        items={[
          { label: '存稿够安全线', ok: cap.stockDays >= cfg.bufferDays },
          { label: '追读录了 3 章以上', ok: rt.count >= 3 },
          { label: '台账记了 7 天以上', ok: ops.days >= 7 },
        ]}
        note="运营只看趋势，不看单日。追读掉了先读掉点上一章的章末，别第一反应是改文。"
      />
    </div>
  )
}

function RetentionChart({ stats }: { stats: RetentionStats }) {
  const pts = stats.points
  const [hover, setHover] = useState<number | null>(null)
  if (pts.length < 2) {
    return <EmptyHint>至少录两章追读才能画曲线。</EmptyHint>
  }
  const W = 720
  const H = 180
  const P = 30
  const reads = pts.map((p) => p.reads)
  const max = Math.max(...reads)
  const min = Math.min(...reads)
  const span = max - min || Math.max(1, max)
  const x = (i: number) => P + (i * (W - P * 2)) / Math.max(1, pts.length - 1)
  const y = (v: number) => H - P - ((v - min) / span) * (H - P * 2)
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.reads).toFixed(1)}`).join(' ')
  const area = `${line} L${x(pts.length - 1).toFixed(1)},${H - P} L${x(0).toFixed(1)},${H - P} Z`
  const step = Math.max(1, Math.ceil(pts.length / 10))
  const hp = hover != null ? pts[hover] : null
  const cliffCount = pts.filter((p) => p.cliff).length

  return (
    <div className="rounded-lg border border-line bg-paper/40 p-2">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="追读曲线，横轴章号，纵轴追读人数">
        {/* 第44项：横向网格（4 条）+ 刻度字号 9→11 */}
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const v = min + span * t
          return (
            <g key={t}>
              <line x1={P} x2={W - P} y1={y(v)} y2={y(v)} stroke="var(--color-line)" strokeDasharray={t === 0 ? undefined : '3 3'} opacity={t === 0 ? 0.9 : 0.55} />
              <text x={4} y={y(v) + 4} fontSize="11" fill="var(--color-ink-soft)">
                {Math.round(v)}
              </text>
            </g>
          )
        })}
        {/* 竖向网格对齐章号刻度 */}
        {pts.map((p, i) =>
          i % step === 0 || i === pts.length - 1 ? (
            <line key={`v${p.chapterNo}`} x1={x(i)} x2={x(i)} y1={P} y2={H - P} stroke="var(--color-line)" strokeDasharray="3 3" opacity={0.35} />
          ) : null,
        )}
        <path d={area} fill="color-mix(in srgb, var(--color-brand) 10%, transparent)" />
        <path d={line} fill="none" stroke="var(--color-brand)" strokeWidth="2" strokeLinejoin="round" />
        {pts.map((p, i) => (
          <circle
            key={p.chapterNo}
            cx={x(i)}
            cy={y(p.reads)}
            r={p.cliff ? 4.5 : 2.6}
            fill={p.cliff ? 'var(--color-danger-dot)' : 'var(--color-brand)'}
          />
        ))}
        {/* hover 命中区：每章一条透明竖带，鼠标移上去读具体值 */}
        {pts.map((p, i) => {
          const band = (W - P * 2) / Math.max(1, pts.length - 1)
          return (
            <rect
              key={`h${p.chapterNo}`}
              x={x(i) - band / 2}
              y={P}
              width={band}
              height={H - P * 2}
              fill="transparent"
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              style={{ cursor: 'crosshair' }}
            />
          )
        })}
        {hp && hover != null && (
          <g pointerEvents="none">
            <line x1={x(hover)} x2={x(hover)} y1={P} y2={H - P} stroke="var(--color-brand)" strokeWidth="1" opacity={0.5} />
            <g transform={`translate(${Math.min(W - 118, Math.max(4, x(hover) - 56))}, ${Math.max(4, y(hp.reads) - 34)})`}>
              <rect width="114" height="30" rx="6" fill="var(--color-surface)" stroke="var(--color-line)" />
              <text x="8" y="13" fontSize="11" fill="var(--color-ink-soft)">第 {hp.chapterNo} 章</text>
              <text x="8" y="26" fontSize="11" fontWeight="600" fill={hp.cliff ? 'var(--color-danger-ink)' : 'var(--color-ink)'}>
                {fmt(hp.reads)} 人{hp.cliff ? ' · 断崖' : ''}
              </text>
            </g>
          </g>
        )}
        {pts.map((p, i) =>
          i % step === 0 || i === pts.length - 1 ? (
            <text key={`l${p.chapterNo}`} x={x(i)} y={H - 8} fontSize="11" fill="var(--color-ink-soft)" textAnchor="middle">
              {p.chapterNo}
            </text>
          ) : null,
        )}
      </svg>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-ink-soft/85">
        <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full" style={{ background: 'var(--color-danger-dot)' }} />断崖章（单章跌幅超阈值）</span>
        <span>共 {cliffCount} 个断点 · 悬停曲线读具体数值</span>
      </div>
    </div>
  )
}

export function OpsPage() {
  return (
    <RequireProject>
      <OpsInner />
    </RequireProject>
  )
}

