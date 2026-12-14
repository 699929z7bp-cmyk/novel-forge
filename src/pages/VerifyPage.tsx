import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'
import { projectById } from '../db/queries'
import type { BenchmarkRow, SignalRow } from '../db/types'
import { RequireProject } from '../components/RequireProject'
import { TagInput } from '../components/TagInput'
import { AiCandidates } from '../components/AiCandidates'
import { ConfirmButton } from '../components/ConfirmButton'
import { PageSkeleton, Badge, Btn, Checkbox, EmptyHint, Field, Input, PageHeader, Section, Select, Textarea } from '../components/ui'
import { NextStepBar } from '../components/NextStepBar'
import { useDraft } from '../hooks/useDraft'
import { useApp } from '../store/app'
import { BOOK_STATUS, CHANNELS, OPENING_SCENES, PITFALL_POOL, VERDICTS } from '../lib/options'
import { benchmarkStats, classifySignal, homogeneity, LEVEL_TEXT, LEVEL_TONE, SAMPLE_MIN } from '../lib/verify'
import { verifyChecks } from '../lib/verifyProgress'
import { DsImportPanel } from '../components/DsImportPanel'
import { toast } from '../lib/toast'

const TABS = [
  { key: 'signal', label: '题材信号' },
  { key: 'bench', label: '对标表' },
  { key: 'homo', label: '同质化' },
  { key: 'reader', label: '读者画像' },
  { key: 'verdict', label: '结论' },
] as const
type TabKey = (typeof TABS)[number]['key']

const cell =
  'w-full rounded-md border border-transparent bg-transparent px-1.5 py-1 text-xs outline-none transition-[color,background-color,border-color,box-shadow,transform,opacity] hover:border-line focus:border-brand focus:bg-surface'
const th = 'whitespace-nowrap px-2 py-2 text-left text-xs font-medium text-ink-soft'

const parseTags = (s: string) =>
  s
    .split(/[,，、|]+/)
    .map((t) => t.trim())
    .filter(Boolean)

/** 数字夹取：非法/越界不静默归零，先落到合法区间 */
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, Number.isFinite(n) ? n : 0))

function VerifyInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  // 页签记忆：切走再回来不丢位置
  const [tab, setTabRaw] = useState<TabKey>(() => {
    const t = sessionStorage.getItem('nf:verify-tab')
    return TABS.some((x) => x.key === t) ? (t as TabKey) : 'signal'
  })
  const setTab = (t: TabKey) => {
    sessionStorage.setItem('nf:verify-tab', t)
    setTabRaw(t)
  }
  const [importing, setImporting] = useState(false)
  const [importText, setImportText] = useState('')
  /** 联网榜单面板（DaoSearch）是否展开 */
  const [dsOpen, setDsOpen] = useState(false)
  /** 刚新加的对标行 id：置顶显示，避免 0 首订沉底找不到 */
  const [pinnedId, setPinnedId] = useState<number | null>(null)

  const project = useLiveQuery(() => projectById(projectId), [projectId])
  const signals = useLiveQuery(
    () => db.signals.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  const benchmarks = useLiveQuery(
    () => db.benchmarks.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  const reader = useLiveQuery(() => db.readers.get(projectId), [projectId])

  const { draft: proj, patch: patchProj } = useDraft(project, (p) =>
    db.projects.update(projectId, { ...p, updatedAt: Date.now() }),
  )
  // upsert：行还没建时 update 命中 0 行，回退 put，消除「先拖滑条后建行」的竞态
  const { draft: rd, patch: patchReader } = useDraft(reader, async (p) => {
    const n = await db.readers.update(projectId, { ...p, updatedAt: Date.now() })
    if (!n) {
      await db.readers.put({
        projectId,
        malePct: 50,
        ageRange: '',
        scene: '',
        payHabit: '',
        pitfalls: [],
        note: '',
        ...p,
        updatedAt: Date.now(),
      })
    }
  })

  useEffect(() => {
    db.readers.get(projectId).then((r) => {
      if (!r) {
        db.readers.put({
          projectId,
          malePct: 50,
          ageRange: '',
          scene: '',
          payHabit: '',
          pitfalls: [],
          note: '',
          updatedAt: now(),
        })
      }
    })
  }, [projectId])

  /** 已有书名（去空格小写），联网导入时去重 */
  const existingTitles = useMemo(
    () => new Set((benchmarks ?? []).map((b) => b.title.replace(/\s+/g, '').toLowerCase())),
    [benchmarks],
  )
  const stats = useMemo(() => benchmarkStats(benchmarks ?? []), [benchmarks])
  /** 当前频道的全职口径：只有首订成立的频道才有线，其余不做全职判断 */
  const ft = CHANNELS.find((c) => c.value === proj?.channel)?.fullTime
  const homo = useMemo(
    () => (proj ? homogeneity(proj, benchmarks ?? []) : null),
    [proj, benchmarks],
  )

  if (!project || !proj || !signals || !benchmarks || !rd || !homo) {
    return <PageSkeleton stats={3} main="h-64" rows={3} />
  }

  const sortedSignals = [...signals].sort(
    (a, b) => b.sampleDate.localeCompare(a.sampleDate) || b.createdAt - a.createdAt,
  )
  const latest = sortedSignals[0]
  const signal = latest ? classifySignal(latest) : null
  const bench = [...benchmarks].sort((a, b) => b.firstOrder - a.firstOrder)
  // 刚新加的行置顶，录完立刻看得见
  if (pinnedId != null) {
    const i = bench.findIndex((x) => x.id === pinnedId)
    if (i > 0) {
      const [row] = bench.splice(i, 1)
      bench.unshift(row)
    }
  }

  const verdictLabel = VERDICTS.find((v) => v.value === proj.verdict)?.label ?? '未签'
  /** 首订分档：中位数只给一个数，分布才看得出是「一片 300」还是「两本 3000 撑起来」 */
  const hist = [
    { label: '1–99', min: 0, max: 100 },
    { label: '100–299', min: 100, max: 300 },
    { label: '300–999', min: 300, max: 1000 },
    { label: '1000–2999', min: 1000, max: 3000 },
    { label: '3000+', min: 3000, max: Number.POSITIVE_INFINITY },
  // firstOrder=0 是「未录」，不是「首订 0–99」，不进任何桶，避免污染分布
  ].map((b) => ({ ...b, n: benchmarks.filter((x) => x.firstOrder > 0 && x.firstOrder >= b.min && x.firstOrder < b.max).length }))
  const histMax = Math.max(1, ...hist.map((b) => b.n))
  const fieldDone = benchmarks.filter((b) => b.tags.length > 0 && (b.blurb ?? '').trim() && b.opening).length
  const pitchClashBooks = benchmarks.filter((b) => b.pitchClash)
  const openingClashBooks = proj.opening ? benchmarks.filter((b) => b.opening === proj.opening) : []

  // 写库包一层：失败有回执，不静默丢一笔；updatedAt 同步刷新，供表格行重挂载回显
  const saveBench = async (id: number, patch: Partial<BenchmarkRow>) => {
    try {
      await db.benchmarks.update(id, { ...patch, updatedAt: now() })
    } catch {
      toast('保存失败，请重试', 'error')
    }
  }
  const patchSignal = async (id: number, patch: Partial<SignalRow>) => {
    try {
      await db.signals.update(id, { ...patch, updatedAt: now() })
    } catch {
      toast('保存失败，请重试', 'error')
    }
  }

  const addBench = async () => {
    const id = await db.benchmarks.add({
      projectId,
      title: '',
      author: '',
      words: 0,
      status: '连载',
      favorites: 0,
      firstOrder: 0,
      dailyWords: 0,
      chapterWords: 0,
      rating: 0,
      tags: [],
      blurb: '',
      opening: '',
      pitchClash: false,
      createdAt: now(),
      updatedAt: now(),
    })
    setPinnedId(id)
  }

  const runImport = async () => {
    const lines = importText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
    if (!lines.length) return
    const existing = new Set((benchmarks ?? []).map((b) => b.title.trim()))
    const rows: BenchmarkRow[] = []
    let dup = 0
    let bad = 0
    for (const line of lines) {
      const p = line.split(/\t|\|/).map((s) => s.trim())
      const title = (p[0] ?? '').trim()
      if (!title) {
        bad++
        continue
      }
      if (existing.has(title)) {
        dup++
        continue
      }
      existing.add(title)
      rows.push({
        projectId,
        title,
        author: p[1] ?? '',
        words: clamp(Number(p[2]), 0, 2000),
        status: (BOOK_STATUS as readonly string[]).includes(p[3] ?? '') ? p[3] : '连载',
        firstOrder: clamp(Number(p[4]), 0, 999999),
        favorites: clamp(Number(p[5]), 0, 9999999),
        tags: parseTags(p[6] ?? ''),
        blurb: p[7] ?? '',
        opening: (OPENING_SCENES as readonly string[]).includes(p[8] ?? '') ? p[8] : '',
        dailyWords: clamp(Number(p[9]), 0, 99999),
        chapterWords: clamp(Number(p[10]), 0, 9999),
        rating: clamp(Number(p[11]), 0, 10),
        pitchClash: false,
        createdAt: now(),
        updatedAt: now(),
      })
    }
    try {
      if (rows.length) await db.benchmarks.bulkAdd(rows)
    } catch {
      toast('导入失败，请重试', 'error')
      return
    }
    setImportText('')
    setImporting(false)
    toast(
      `导入 ${rows.length} 条${dup ? ` · 重复跳过 ${dup}` : ''}${bad ? ` · 缺书名跳过 ${bad}` : ''}`,
      rows.length ? 'ok' : 'info',
    )
  }

  return (
    <div className="space-y-4">
      <PageHeader
        step="②"
        title="选题验证"
        desc="软件在这里做统计：信号判定、首订分布、同质化三项量化。做不做的决定不在这里——但页面最后会逼你交出一个结论和 3 个差异化备选。"
      />

      {/* 四件事一句话讲完：信号、样本、同质化、结论，切页也不丢 */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-line/70 bg-surface px-3 py-2 text-xs text-ink-soft">
        <span className="flex items-center gap-1.5">
          题材信号
          {signal ? <Badge tone={signal.tone}>{signal.label}</Badge> : <b className="text-ink-soft/85">未记录</b>}
        </span>
        <span>
          对标 <b className="text-ink tabular-nums">{stats.count}</b> 本
        </span>
        <span>
          首订中位数{' '}
          <b className="text-ink tabular-nums">{stats.count ? stats.medianFirstOrder.toFixed(0) : '—'}</b>
        </span>
        <span className="flex items-center gap-1.5">
          同质化 <Badge tone={LEVEL_TONE[homo.worst]}>{LEVEL_TEXT[homo.worst]}</Badge>
        </span>
        <span className="ml-auto">
          结论 <b className={proj.verdict === 'doing' ? 'text-brand' : 'text-ink'}>{verdictLabel}</b>
        </span>
      </div>

      <div className="flex gap-1 overflow-x-auto rounded-xl border border-line/70 bg-surface p-1 thin-scroll">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`shrink-0 rounded-lg px-3 py-1.5 text-xs transition-[color,background-color,border-color,box-shadow,transform,opacity] ${
              tab === t.key ? 'bg-brand/10 font-medium text-brand' : 'text-ink-soft hover-row'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'signal' && (
        <div className="space-y-4">
          {signal ? (
            <div className="rounded-xl border border-line bg-surface p-5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-ink-soft">当前信号</span>
                <Badge tone={signal.tone}>{signal.label}</Badge>
                <span className="text-xs text-ink-soft/85">观测日 {latest.sampleDate || '—'}</span>
              </div>
              <ul className="mt-3 space-y-1">
                {signal.reasons.map((r) => (
                  <li key={r} className="text-xs text-ink">
                    · {r}
                  </li>
                ))}
              </ul>
              <p className="mt-3 border-t border-line pt-3 text-xs leading-relaxed text-ink-soft">
                {signal.advice}
              </p>
            </div>
          ) : (
            <EmptyHint>
              还没有观测记录。这三项（分类页前 50 同题材占比、头部均字数、近 90 天新书榜同题材本数）要自己去平台分类榜或公开榜单查；「联网榜单」只给对标表取热度，不含这些信号。拿不到也能开写，跳过即可。
            </EmptyHint>
          )}

          <Section
            title="观测记录"
            desc="同一题材可以多记几次，信号看最新一条。榜单数据手工录或用 CSV 整理后贴进来。"
            actions={
              <Btn
                variant="primary"
                onClick={() =>
                  db.signals.add({
                    projectId,
                    sampleDate: new Date().toISOString().slice(0, 10),
                    sameGenreInTop50: 0,
                    topAvgWords: 0,
                    newInRank90d: 0,
                    note: '',
                    createdAt: now(),
                    updatedAt: now(),
                  })
                }
              >
                + 记一次
              </Btn>
            }
          >
            {sortedSignals.length === 0 ? (
              <EmptyHint>空。</EmptyHint>
            ) : (
              <div className="space-y-2">
                {sortedSignals.map((s) => {
                  const k = classifySignal(s)
                  return (
                    <div
                      key={s.id}
                      className="grid items-end gap-2 rounded-lg border border-line p-2 sm:grid-cols-[110px_1fr_1fr_1fr_auto_auto]"
                    >
                      <label className="block">
                        <span className="mb-0.5 block text-xs text-ink-soft">观测日</span>
                        <Input
                          type="date"
                          className="px-1.5 py-1 text-xs"
                          value={s.sampleDate}
                          onChange={(e) => patchSignal(s.id!, { sampleDate: e.target.value })}
                        />
                      </label>
                      <label className="block">
                        <span className="mb-0.5 block text-xs text-ink-soft">前 50 同题材</span>
                        <Input
                          type="number"
                          min={0}
                          max={50}
                          className="px-1.5 py-1 text-xs"
                          value={s.sameGenreInTop50}
                          onChange={(e) =>
                            patchSignal(s.id!, { sameGenreInTop50: clamp(Number(e.target.value), 0, 50) })
                          }
                        />
                      </label>
                      <label className="block">
                        <span className="mb-0.5 block text-xs text-ink-soft">头部均字数（万）</span>
                        <Input
                          type="number"
                          min={0}
                          max={2000}
                          className="px-1.5 py-1 text-xs"
                          value={s.topAvgWords}
                          onChange={(e) => patchSignal(s.id!, { topAvgWords: clamp(Number(e.target.value), 0, 2000) })}
                        />
                      </label>
                      <label className="block">
                        <span className="mb-0.5 block text-xs text-ink-soft">90 天进榜新书</span>
                        <Input
                          type="number"
                          min={0}
                          max={100}
                          className="px-1.5 py-1 text-xs"
                          value={s.newInRank90d}
                          onChange={(e) => patchSignal(s.id!, { newInRank90d: clamp(Number(e.target.value), 0, 100) })}
                        />
                      </label>
                      <Badge tone={k.tone}>{k.label}</Badge>
                      <ConfirmButton
                        onConfirm={async () => {
                          try {
                            await db.signals.delete(s.id!)
                          } catch {
                            toast('删除失败，请重试', 'error')
                          }
                        }}
                        title="删除这条观测记录"
                        className="tap active:bg-red-100 inline-flex h-6 items-center rounded-md px-1.5 text-xs text-ink-soft/85 hover:bg-red-50 hover:text-red-600"
                      >
                        ×
                      </ConfirmButton>
                      <label className="block sm:col-span-full">
                        <span className="mb-0.5 block text-xs text-ink-soft">备注（可选）</span>
                        <Input
                          className="px-1.5 py-1 text-xs"
                          placeholder="这次观察到什么：榜单变化、读者反馈、上一轮的判断对不对……"
                          value={s.note ?? ''}
                          onChange={(e) => patchSignal(s.id!, { note: e.target.value })}
                        />
                      </label>
                    </div>
                  )
                })}
              </div>
            )}
          </Section>

          <div className="rounded-xl border border-line bg-surface p-5 text-xs leading-relaxed text-ink-soft">
            <div className="mb-1.5 text-xs font-semibold text-ink">三个信号怎么读</div>
            <p>· 红海：前 50 名同题材占比 &gt; 50%，且头部字数都过 100 万 → 能进，但必须带变量。</p>
            <p>· 蓝海：前 50 名几乎没有 → 九成是没人看，不是机会。</p>
            <p>· 窗口期：某题材 3 个月内突然出现 3–5 本新书进榜 → 真正的机会窗口，通常持续 6–12 个月。</p>
          </div>
        </div>
      )}

      {tab === 'bench' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              { label: '样本', value: `${stats.count}` },
              { label: '首订中位数', value: stats.medianFirstOrder.toFixed(0) },
              { label: '首订天花板', value: `${stats.maxFirstOrder}` },
              { label: '第 10 名首订', value: stats.tenthFirstOrder ? `${stats.tenthFirstOrder}` : '—' },
              { label: '断更率', value: `${(stats.deadRate * 100).toFixed(0)}%` },
              { label: '字数中位数', value: `${stats.medianWords.toFixed(0)} 万` },
            ].map((s) => (
              <div key={s.label} className="rounded-xl border border-line bg-surface px-3 py-2.5">
                <div className="text-xs text-ink-soft">{s.label}</div>
                <div className="mt-0.5 text-base font-semibold">{s.value}</div>
              </div>
            ))}
          </div>

          {stats.count > 0 && (
            <div className="rounded-xl border border-line bg-surface p-3">
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 text-xs text-ink-soft">
                <span>首订分布（{stats.count} 本）</span>
                <span className="tabular-nums">
                  中位数 {stats.medianFirstOrder.toFixed(0)} · 天花板 {stats.maxFirstOrder}
                  {ft?.metric === 'firstOrder' ? ` · 全职线 ${ft.threshold}` : ''}
                </span>
              </div>
              <div className="flex items-end gap-2">
                {hist.map((b) => (
                  <div key={b.label} className="flex-1">
                    <div className="mb-1 text-center text-xs text-ink-soft tabular-nums">{b.n || ''}</div>
                    <div
                      className={`w-full rounded-t ${b.n ? 'bg-brand/55' : 'bg-line'}`}
                      style={{ height: `${Math.max(3, (b.n / histMax) * 56)}px` }}
                    />
                    <div className="mt-1 text-center text-xs text-ink-soft/85">{b.label}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {stats.count > 0 && (() => {
            const ft = CHANNELS.find((c) => c.value === proj.channel)?.fullTime
            // 样本不足：中位数是噪声，不下全职结论，只给灰条提示
            if (!stats.sampleEnough) {
              return (
                <div className="rounded-lg border border-line bg-surface px-3 py-2 text-xs leading-relaxed text-ink-soft">
                  样本 {stats.count} 本，不足 {SAMPLE_MIN} 本，中位数与全职判断不成立——先录够 {SAMPLE_MIN} 本以上再下结论。
                </div>
              )
            }
            // 非首订频道（免费/女频/短篇）：不拿首订量全职，只给口径说明
            if (!ft || ft.metric === 'none') {
              return (
                <div className="rounded-lg border border-line bg-surface px-3 py-2 text-xs leading-relaxed text-ink-soft">
                  {ft?.label ?? '本频道不做首订全职线，首订中位数只作参考。'}
                </div>
              )
            }
            // 一本首订都没填：是「没采到」，不是「首订低」，不出红条
            if (!stats.hasFirstOrder) {
              return (
                <div className="rounded-lg border border-line bg-surface px-3 py-2 text-xs leading-relaxed text-ink-soft">
                  这批样本没有一本填首订（联网热度榜不含首订），首订中位数与全职判断不成立——首订需自己另查后再下结论。
                </div>
              )
            }
            const safe = stats.fullTimeSafe
            return (
              <div className={`rounded-lg border px-3 py-2 text-xs leading-relaxed ${safe ? 'border-brand/30 bg-brand/5 text-brand' : 'border-red-200 bg-red-50 text-red-800'}`}>
                {safe
                  ? `在当前 ${stats.count} 本样本里，首订中位数 ${stats.medianFirstOrder} ≥ ${ft.threshold}，达到本频道全职参考线。是否全职仍由你判断。`
                  : `在当前 ${stats.count} 本样本里，首订中位数 ${stats.medianFirstOrder} < ${ft.threshold}，第 10 名首订 ${stats.tenthFirstOrder}，低于本频道全职参考线。`}
                {stats.deadRate >= 0.3 && ' 断更率超过 30%，说明结构难撑，慎入。'}
              </div>
            )
          })()}

          <Section
            title="对标表"
            desc="可选调研。首订等数据平台不公开展示、拿不到；可点「联网榜单」从 DaoSearch 取公开热度榜（月票/读者数，无首订），或自行粘贴；拿不到就跳过，不影响开写。"
            actions={
              <div className="flex gap-2">
                <Btn onClick={() => setImporting((v) => !v)}>批量粘贴</Btn>
                <Btn onClick={() => setDsOpen((v) => !v)}>联网榜单</Btn>
                <Btn variant="primary" onClick={addBench}>
                  + 加一本
                </Btn>
              </div>
            }
          >
            {importing && (
              <div className="mb-3">
                <Textarea
                  rows={5}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder="每行一本，| 或 Tab 分隔：书名|作者|字数万|状态|首订|收藏|标签(逗号)|简介|开篇桥段|日更|单章|评分"
                  className="font-mono text-xs"
                />
                <div className="mt-2 flex justify-end gap-2">
                  <Btn variant="ghost" onClick={() => setImporting(false)}>
                    取消
                  </Btn>
                  <Btn variant="primary" onClick={runImport}>
                    导入
                  </Btn>
                </div>
              </div>
            )}

            {dsOpen && (
              <DsImportPanel projectId={projectId} existingTitles={existingTitles} onImported={() => {}} />
            )}

            {benchmarks.length === 0 ? (
              <EmptyHint>
                还没有对标书。这是可选调研，拿不到公开数据就跳过。两条录法：右上角「联网榜单」从 DaoSearch 拉公开热度榜（无首订）；或「批量粘贴」，每行一本，书名|作者|字数万|状态|首订|收藏|标签(逗号)|简介|开篇桥段|日更|单章|评分。
              </EmptyHint>
            ) : (
              <div className="overflow-x-auto thin-scroll">
                <table className="w-full min-w-[700px] border-collapse">
                  <thead className="border-b border-line bg-paper/70">
                    <tr>
                      <th className={`${th} w-36`}>书名</th>
                      <th className={`${th} w-14`}>首订</th>
                      <th className={`${th} w-14`}>字数万</th>
                      <th className={`${th} w-14`}>状态</th>
                      <th className={`${th} w-14`}>作者</th>
                      <th className={`${th} w-14`}>日更</th>
                      <th className={`${th} w-14`}>单章</th>
                      <th className={`${th} w-12`}>评分</th>
                      <th className={`${th} w-6`}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {bench.map((b) => (
                      <FragmentRow key={b.id} b={b} save={saveBench} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-ink-soft/85">
              <span>第二行填标签、一句话简介、开篇桥段——这三项决定「同质化」三项评分的准确性。</span>
              <span className="tabular-nums">
                三项都填 {fieldDone} / {benchmarks.length} 本
              </span>
            </div>
          </Section>
        </div>
      )}

      {tab === 'homo' && (
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-3">
            <ScoreCard
              title="标签重合度"
              value={`${homo.tagAvg} 个`}
              level={homo.tagLevel}
              desc={`你的 3–5 个标签，与前 ${homo.tagSample} 本对标书平均重合 ${homo.tagAvg} 个。≥4 个需要强变量。`}
              hint="低于 3 个：你的标签体系还没对上读者搜索习惯，也可能是差异化的机会。"
            />
            <ScoreCard
              title="卖点重合度"
              value={`${homo.pitchClash} 本`}
              level={homo.pitchLevel}
              desc="你逐本把对标简介压成一句话，跟自己的卖点比完，勾上「简介撞车」的才算数。"
              hint="这是人工判断，软件不猜语义。≥5 本撞车基本等于没有差异化。"
            />
            <ScoreCard
              title="开篇桥段重合度"
              value={`${homo.openingCount} 本`}
              level={homo.openingLevel}
              desc={`你的开篇是「${proj.opening || '未选'}」，对标表里有 ${homo.openingCount} 本撞了。`}
              hint="撞 10 本以上必须换。你的开篇桥段在对标表里选。"
            />
          </div>

          <Section title="你的开篇桥段" desc="选一个最接近你第一章开场的。改完上面的分数会跟着变。">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="开篇桥段">
                <Select value={proj.opening ?? ''} onChange={(e) => patchProj({ opening: e.target.value })}>
                  <option value="">未选</option>
                  {OPENING_SCENES.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="flex items-end">
                <div
                  className={`w-full rounded-lg border px-3 py-2 text-xs leading-relaxed ${
                    homo.worst === 'danger'
                      ? 'border-red-200 bg-red-50 text-red-800'
                      : homo.worst === 'warn'
                        ? 'border-amber-200 bg-amber-50 text-amber-900'
                        : 'border-brand/30 bg-brand/5 text-brand'
                  }`}
                >
                  综合：{LEVEL_TEXT[homo.worst]}
                  {homo.worst === 'danger'
                    ? ' —— 三项里至少一项已经撞到红线，必须换角度，不能只改书名简介。'
                    : homo.worst === 'warn'
                      ? ' —— 有重合但没有撞死，准备好那句「我和榜单不一样的地方」。'
                      : ' —— 没有明显同质化。'}
                </div>
              </div>
            </div>
          </Section>

          <Section title="撞了哪几本" desc="只给计数没用，知道撞的是谁，才知道该绕开哪条路。">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-line bg-paper/50 p-3">
                <div className="text-xs text-ink-soft">简介撞车 {pitchClashBooks.length} 本</div>
                {pitchClashBooks.length === 0 ? (
                  <p className="mt-1.5 text-xs leading-relaxed text-ink-soft/85">
                    一对一对标时还没勾过「简介撞车」。
                  </p>
                ) : (
                  <ul className="mt-1.5 space-y-1">
                    {pitchClashBooks.map((b) => (
                      <li key={b.id} className="text-xs leading-relaxed text-ink">
                        《{b.title || '未命名'}》
                        {b.tags.length > 0 && <span className="text-ink-soft/85"> · {b.tags.join('、')}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="rounded-lg border border-line bg-paper/50 p-3">
                <div className="text-xs text-ink-soft">开篇撞车 {openingClashBooks.length} 本</div>
                {!proj.opening ? (
                  <p className="mt-1.5 text-xs leading-relaxed text-ink-soft/85">还没选你的开篇桥段。</p>
                ) : openingClashBooks.length === 0 ? (
                  <p className="mt-1.5 text-xs leading-relaxed text-ink-soft/85">
                    对标表里没有一本用「{proj.opening}」开场，这个位置还空着。
                  </p>
                ) : (
                  <ul className="mt-1.5 space-y-1">
                    {openingClashBooks.map((b) => (
                      <li key={b.id} className="text-xs leading-relaxed text-ink">
                        《{b.title || '未命名'}》
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </Section>

          <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 text-xs leading-relaxed text-amber-900">
            <div className="font-semibold">失败点提醒</div>
            <p className="mt-1.5">
              验证做完只得到「能做」，没得到「怎么做才不一样」，等于白做。
              这一页的三项分数存在的意义，是逼你去写最后那 3 个差异化备选。
            </p>
          </div>
        </div>
      )}

      {tab === 'reader' && (
        <div className="space-y-4">
          <Section title="读者画像" desc="可选，凭经验估即可。雷点比爽点更重要——爽点没给到只是平庸，雷点踩了直接掉收藏；拿不准就留空，不影响开写。">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={`性别比例（男 ${rd.malePct}% / 女 ${100 - rd.malePct}%）`}>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={rd.malePct}
                  onChange={(e) => patchReader({ malePct: Number(e.target.value) })}
                  className="w-full accent-brand"
                />
                <div className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-pink-200">
                  <div className="h-full min-w-[2px] bg-brand" style={{ width: `${rd.malePct}%` }} />
                </div>
              </Field>
              <Field label="年龄段">
                <Input
                  value={rd.ageRange}
                  placeholder="25–35 岁"
                  onChange={(e) => patchReader({ ageRange: e.target.value })}
                />
              </Field>
              <Field label="阅读场景" hint="通勤碎片 / 睡前连续">
                <Input
                  value={rd.scene}
                  placeholder="地铁通勤，一次 20 分钟"
                  onChange={(e) => patchReader({ scene: e.target.value })}
                />
              </Field>
              <Field label="付费习惯" hint="整本订阅 / 按章 / 免费看广告">
                <Input
                  value={rd.payHabit}
                  placeholder="免费站为主，能接受看广告"
                  onChange={(e) => patchReader({ payHabit: e.target.value })}
                />
              </Field>
              <Field label="雷点清单" className="sm:col-span-2" hint="这个题材读者明确不能接受的，记下来写正文时自己提醒自己；软件不自动逐条核对。">
                <TagInput
                  value={rd.pitfalls}
                  onChange={(pitfalls) => patchReader({ pitfalls })}
                  suggestions={PITFALL_POOL}
                  placeholder="回车添加，如：主角窝囊超过3章"
                />
              </Field>
              <Field label="备注" className="sm:col-span-2">
                <Textarea rows={2} value={rd.note} onChange={(e) => patchReader({ note: e.target.value })} />
              </Field>
            </div>
          </Section>

          {rd.pitfalls.length > 0 && (
            <div className="rounded-xl border border-line bg-surface p-4">
              <div className="text-xs font-semibold">雷点核对表（{rd.pitfalls.length} 条）</div>
              <div className="mt-2 space-y-1">
                {rd.pitfalls.map((p) => (
                  <div key={p} className="flex items-center gap-2 text-xs text-ink-soft">
                    <span className="text-red-400">✗</span>
                    {p}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'verdict' && (
        <div className="space-y-4">
          <Section title="验证结论" desc="软件只给数据。做不做，你签字。顶部摘要条已有信号/中位数/同质化/样本，这里不重复陈列。">
            <div className="grid gap-3 sm:grid-cols-3">
              {VERDICTS.map((v) => {
                const on = (proj.verdict ?? '') === v.value
                return (
                  <button
                    key={v.value}
                    onClick={() => patchProj({ verdict: v.value })}
                    className={`rounded-xl border p-4 text-left transition-[color,background-color,border-color,box-shadow,transform,opacity] ${
                      on ? 'border-brand bg-brand/5 ring-1 ring-brand/20' : 'border-line bg-surface hover:border-ink-soft/30'
                    }`}
                  >
                    <div className={`text-sm font-semibold ${on ? 'text-brand' : 'text-ink'}`}>{v.label}</div>
                    <div className="mt-1 text-xs leading-relaxed text-ink-soft">{v.desc}</div>
                  </button>
                )
              })}
            </div>
            <div className="mt-4">
              <Field label="一句话理由" hint="写复盘时最有用的一句话。">
                <Textarea
                  rows={2}
                  value={proj.verdictNote ?? ''}
                  placeholder="首订中位数 800，红海但有窗口，我的变量是……"
                  onChange={(e) => patchProj({ verdictNote: e.target.value })}
                />
              </Field>
            </div>
          </Section>

          <Section
            title="3 个差异化备选方案"
            desc="每一条都要能被一句话说清，且读者在乎。填不满 3 条，说明还没想清楚「怎么做才不一样」。"
          >
            <div className="space-y-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="w-5 shrink-0 text-center text-xs text-ink-soft/85">{i + 1}</span>
                  <Input
                    value={proj.alternatives?.[i] ?? ''}
                    placeholder={
                      i === 0 ? '变量一：把主视角从主角换成对手' : i === 1 ? '变量二：把升级线换成经营线' : '变量三：把爽点从打脸换成揭秘'
                    }
                    onChange={(e) => {
                      const next = [...(proj.alternatives ?? ['', '', ''])]
                      next[i] = e.target.value
                      patchProj({ alternatives: next })
                    }}
                  />
                </div>
              ))}
            </div>

            {(() => {
              const altCount = (proj.alternatives ?? []).filter((x) => x && x.trim()).length
              const noteFilled = !!(proj.verdictNote ?? '').trim()
              if (proj.verdict === 'doing' && altCount < 3) {
                return (
                  <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
                    结论选了「做」，但差异化备选还不满 3 条。这就是典型失败点：验证做完只得到「能做」。
                  </div>
                )
              }
              if (proj.verdict === 'pivot' && altCount < 1) {
                return (
                  <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
                    结论选了「换角度」，但还没写换成哪个角度。备选至少写 1 条，否则换无可换。
                  </div>
                )
              }
              if (proj.verdict === 'not' && !noteFilled) {
                return (
                  <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
                    结论选了「不做」，但一句话理由空着。写清为什么否掉，复盘才分得清是题材不行还是这次判断错了。
                  </div>
                )
              }
              return null
            })()}

            <AiCandidates
              label="出 5 个差异化备选"
              task="这本书要跟同题材拉开差别，给出「差异化备选」的候选。每条都是可执行的做法（换变量：视角 / 代价 / 爽点来源 / 结构 / 时间线 / 身份），不是形容词，也不是书名。"
              count={5}
              context={() =>
                [
                  `书名：${proj.title}`,
                  `题材：${proj.genreGroup} / ${proj.subGenres.join('、')}`,
                  `标签：${proj.tags.join('、')}`,
                  `频道：${proj.channel}`,
                  `卖点：${proj.pitch || '（未填）'}`,
                  `开篇桥段：${proj.opening || '（未填）'}`,
                  `已有备选：${(proj.alternatives ?? []).filter((x) => x && x.trim()).join(' / ') || '（无）'}`,
                  benchmarks.length
                    ? `对标书（书名/标签）：${benchmarks
                        .slice(0, 6)
                        .map((b) => `${b.title}(${b.tags.join('、')})`)
                        .join('；')}`
                    : '对标：暂无',
                ]
                  .filter(Boolean)
                  .join('\n')
              }
              onAdopt={(text) => {
                const next = [...(proj.alternatives ?? ['', '', ''])]
                const slot = next.findIndex((x) => !x || !x.trim())
                if (slot === -1) {
                  toast('3 条备选已满，先删一条再采纳', 'info')
                  return
                }
                next[slot] = text
                patchProj({ alternatives: next })
              }}
              note="只出候选，不自动填。三条满了好处是：你有一版可替换的，不是只有一条路。"
            />
          </Section>
        </div>
      )}

      <NextStepBar
        step="② 验证"
        to="/direction"
        nextLabel="③ 方向"
        items={verifyChecks({
          project: proj,
          signalCount: signals?.length ?? 0,
          sampleCount: stats.count,
          readerFilled: !!(
            (rd.ageRange ?? '').trim() ||
            (rd.scene ?? '').trim() ||
            (rd.payHabit ?? '').trim() ||
            rd.pitfalls.length
          ),
        })}
        note="这一页是可选的市场调研：签个做 / 换角度 / 不做，只是给自己一个决定。对标、信号、画像按需填，不凑齐也能去写。"
      />
    </div>
  )
}

function ScoreCard({
  title,
  value,
  level,
  desc,
  hint,
}: {
  title: string
  value: string
  level: 'na' | 'safe' | 'warn' | 'danger'
  desc: string
  hint: string
}) {
  return (
    <div className="rounded-xl border border-line bg-surface p-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold">{title}</span>
        <Badge tone={LEVEL_TONE[level]}>{LEVEL_TEXT[level]}</Badge>
      </div>
      <div
        className={`mt-2 text-2xl font-semibold ${
          level === 'danger' ? 'text-red-600' : level === 'warn' ? 'text-amber-700' : 'text-ink'
        }`}
      >
        {value}
      </div>
      <p className="mt-1.5 text-xs leading-relaxed text-ink-soft">{desc}</p>
      <p className="mt-1.5 border-t border-line pt-1.5 text-xs leading-relaxed text-ink-soft/85">{hint}</p>
    </div>
  )
}

function FragmentRow({
  b,
  save,
}: {
  b: BenchmarkRow
  save: (id: number, patch: Partial<BenchmarkRow>) => Promise<unknown>
}) {
  // 受控草稿：编辑中本地持有，外部更新只在「没在改」时回显，onBlur 提交当前草稿，
  // 不再拿渲染时的旧值 onBlur 覆盖云端/另一窗口刚改的新值
  const [draft, setDraft] = useState<BenchmarkRow>(b)
  const dirty = useRef(false)
  useEffect(() => {
    if (!dirty.current) setDraft(b)
  }, [
    b.updatedAt, b.title, b.firstOrder, b.words, b.status, b.author,
    b.dailyWords, b.chapterWords, b.rating, b.tags, b.blurb, b.opening, b.favorites, b.pitchClash,
  ])
  const set = (patch: Partial<BenchmarkRow>) => {
    dirty.current = true
    setDraft((d) => ({ ...d, ...patch }))
  }
  const commit = (patch: Partial<BenchmarkRow>) => {
    dirty.current = false
    void save(b.id!, patch)
  }
  // 数字夹取：负数/超大不入库
  const num = (v: string, max: number) => clamp(Number(v), 0, max)

  return (
    <>
      <tr className="border-b border-line/50 hover-row">
        <td className="px-1">
          <input
            className={cell}
            value={draft.title}
            placeholder="书名"
            onChange={(e) => set({ title: e.target.value })}
            onBlur={(e) => e.target.value !== b.title && commit({ title: e.target.value })}
          />
        </td>
        <td className="px-1">
          <input
            type="number"
            min={0}
            className={`${cell} font-medium`}
            value={draft.firstOrder || ''}
            placeholder="首订"
            onChange={(e) => set({ firstOrder: num(e.target.value, 999999) })}
            onBlur={(e) => commit({ firstOrder: num(e.target.value, 999999) })}
          />
        </td>
        <td className="px-1">
          <input
            type="number"
            min={0}
            className={cell}
            value={draft.words || ''}
            onChange={(e) => set({ words: num(e.target.value, 2000) })}
            onBlur={(e) => commit({ words: num(e.target.value, 2000) })}
          />
        </td>
        <td className="px-1">
          <select
            className={`${cell} cursor-pointer`}
            value={draft.status}
            onChange={(e) => commit({ status: e.target.value })}
          >
            {BOOK_STATUS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </td>
        <td className="px-1">
          <input
            className={cell}
            value={draft.author}
            onChange={(e) => set({ author: e.target.value })}
            onBlur={(e) => e.target.value !== b.author && commit({ author: e.target.value })}
          />
        </td>
        <td className="px-1">
          <input
            type="number"
            min={0}
            className={cell}
            value={draft.dailyWords || ''}
            onChange={(e) => set({ dailyWords: num(e.target.value, 99999) })}
            onBlur={(e) => commit({ dailyWords: num(e.target.value, 99999) })}
          />
        </td>
        <td className="px-1">
          <input
            type="number"
            min={0}
            className={cell}
            value={draft.chapterWords || ''}
            onChange={(e) => set({ chapterWords: num(e.target.value, 9999) })}
            onBlur={(e) => commit({ chapterWords: num(e.target.value, 9999) })}
          />
        </td>
        <td className="px-1">
          <input
            type="number"
            min={0}
            max={10}
            step="0.1"
            className={cell}
            value={draft.rating || ''}
            onChange={(e) => set({ rating: clamp(Number(e.target.value), 0, 10) })}
            onBlur={(e) => commit({ rating: clamp(Number(e.target.value), 0, 10) })}
          />
        </td>
        <td className="px-1">
          <ConfirmButton
            title={`删除《${b.title || '未命名'}》`}
            onConfirm={async () => {
              try {
                await db.benchmarks.delete(b.id!)
              } catch {
                toast('删除失败，请重试', 'error')
              }
            }}
            className="inline-flex h-6 items-center rounded-md px-1.5 text-xs text-ink-soft/85 transition-[color,background-color,border-color,box-shadow,transform,opacity] hover:bg-red-50 hover:text-red-600"
          />
        </td>
      </tr>
      <tr className="border-b border-line hover-row">
        <td colSpan={9} className="px-2 pb-2">
          <div className="grid items-center gap-2 sm:grid-cols-[1.1fr_1.8fr_1fr_64px_auto]">
            <input
              className={`${cell} bg-paper/60`}
              value={draft.tags.join('，')}
              placeholder="标签，逗号分隔"
              onChange={(e) => set({ tags: parseTags(e.target.value) })}
              onBlur={(e) => {
                const next = parseTags(e.target.value)
                if (next.join() !== b.tags.join()) commit({ tags: next })
              }}
            />
            <input
              className={`${cell} bg-paper/60`}
              value={draft.blurb}
              placeholder="一句话简介（自己压缩）"
              onChange={(e) => set({ blurb: e.target.value })}
              onBlur={(e) => e.target.value !== b.blurb && commit({ blurb: e.target.value })}
            />
            <select
              className={`${cell} cursor-pointer bg-paper/60`}
              value={draft.opening}
              onChange={(e) => commit({ opening: e.target.value })}
            >
              <option value="">开篇桥段未填</option>
              {OPENING_SCENES.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={0}
              title="收藏"
              className={`${cell} bg-paper/60 text-right`}
              value={draft.favorites || ''}
              placeholder="收藏"
              onChange={(e) => set({ favorites: num(e.target.value, 9999999) })}
              onBlur={(e) => commit({ favorites: num(e.target.value, 9999999) })}
            />
            <label className="flex shrink-0 items-center gap-1.5 text-xs text-ink-soft">
              <Checkbox
                size="sm"
                checked={draft.pitchClash}
                onChange={(e) => commit({ pitchClash: e.target.checked })}
              />
              简介撞车
            </label>
          </div>
        </td>
      </tr>
    </>
  )
}

export function VerifyPage() {
  return (
    <RequireProject>
      <VerifyInner />
    </RequireProject>
  )
}
