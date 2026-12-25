import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { toast } from '../lib/toast'
import { noteError } from '../lib/errorLog'
import { db, now } from '../db/db'
import type { DirectionProfile, ID, Project, VolumeRow } from '../db/types'
import { can, ROLE_HINT } from '../lib/permission'
import { useRole } from '../lib/useRole'
import { chaptersOf, projectById } from '../db/queries'
import type { FieldDef } from '../components/EntityList'
import { EntityList } from '../components/EntityList'
import { RequireProject } from '../components/RequireProject'
import { Badge, Btn, EmptyHint, PageHeader, Section } from '../components/ui'
import { VolumeMaterial } from '../components/VolumeMaterial'
import { ThreeLane } from '../components/ThreeLane'
import { writtenProgress } from '../lib/foreshadow'
import { NextStepBar } from '../components/NextStepBar'
import { useApp } from '../store/app'
import {
  VOLUME_WORDS,
  chapterWordsFallback,
  plannedVolumeWords,
  volumeProgress,
  volumeLint,
  chapterRange,
  volumeSortKey,
  renumberVolumes,
  sanitizeVolumeRow,
} from '../lib/volumes'
import { outlineStatus } from '../lib/outlineStatus'
import { readWritingPref } from '../lib/writingPref'
import { structureAdvice, directionBrief, DIRECTION_ROUTE } from '../lib/directionBrief'
import { aiHealth, AiError } from '../lib/ai'
import {
  generateOutlineDraft,
  generateOutlineReview,
  matchDrafts,
  type AiOutlineReview,
  type AiVolumeDraft,
} from '../lib/aiOutline'
import { VOLUME_TEMPLATES, pickTemplate } from '../lib/volumeTemplates'
import { splitIds } from '../lib/characterRefs'

const volumeFields: FieldDef[] = [
  { key: 'title', label: '卷名', type: 'text' },
  { key: 'fromChapter', label: '起始章', type: 'chapter', placeholder: '如 1' },
  { key: 'toChapter', label: '结束章', type: 'chapter', placeholder: '如 30' },
  { key: 'goal', label: '卷目标', type: 'textarea', wide: true },
  { key: 'conflict', label: '卷内主要冲突', type: 'textarea', wide: true },
  { key: 'climax', label: '卷末高潮', type: 'textarea', wide: true },
  { key: 'hook', label: '卷末钩子（引向下一卷）', type: 'textarea', wide: true },
  /* —— 次要信息：收在卡片折叠区，空着不占视觉行 —— */
  { key: 'status', label: '卷状态', type: 'select', options: ['规划中', '连载中', '已完卷'] },
  { key: 'characterIds', label: '本卷人物', type: 'character-picker' },
  { key: 'sideLines', label: '副线 / 支线', type: 'textarea', wide: true },
  { key: 'tags', label: '卷标签', type: 'tags' },
  { key: 'storyDayFrom', label: '故事内第几天（起）', type: 'positiveInt', min: 1, placeholder: '可留空' },
  { key: 'storyDayTo', label: '故事内第几天（止）', type: 'positiveInt', min: 1, placeholder: '可留空' },
  { key: 'note', label: '备注', type: 'textarea', wide: true },
]

const wan = (n: number) => (n >= 10000 ? `${Math.round(n / 10000)} 万` : `${n}`)

interface OutlineAiCard {
  volume: VolumeRow
  draft: AiVolumeDraft
  patch: Partial<VolumeRow>
  filled: number
  adopted: boolean
}

/**
 * 大纲 AI 面板：补空白卷纲 + 评审现有卷纲。
 * 候选先展示，采纳才写库；合并默认只补空白，手写非空不动（见 aiOutline.mergeVolumeDraft）。
 * 只读 / 无权限身份不渲染操作入口。
 */
function OutlineAiPanel({ project, dir, volumes, canEdit }: {
  project: Project
  dir: DirectionProfile | undefined
  volumes: VolumeRow[]
  canEdit: boolean
}) {
  const ai = useApp((s) => s.ai)
  const health = aiHealth(ai)
  const [drafting, setDrafting] = useState(false)
  const [reviewing, setReviewing] = useState(false)
  const [err, setErr] = useState('')
  const [cards, setCards] = useState<OutlineAiCard[]>([])
  const [reviews, setReviews] = useState<AiOutlineReview[]>([])

  if (!canEdit) return null

  const runDraft = async () => {
    setDrafting(true)
    setErr('')
    setReviews([])
    try {
      const drafts = await generateOutlineDraft(ai, project, dir, volumes)
      setCards(matchDrafts(volumes, drafts).map((c) => ({ ...c, adopted: false })))
    } catch (e) {
      setCards([])
      setErr((e as AiError).message || '请求失败')
    } finally {
      setDrafting(false)
    }
  }

  const adopt = async (idx: number) => {
    const card = cards[idx]
    if (!canEdit || !card || card.adopted || card.volume.id == null) return
    try {
      // 与字段级保存同一口径：别窗刚改过这一卷就不覆盖，写失败要可见且不能假报已采纳
      const fresh = await db.volumes.get(card.volume.id)
      if (fresh && fresh.updatedAt > (card.volume.updatedAt ?? 0)) {
        toast('这一卷刚在别处改过，AI 候选没有覆盖它', 'error')
        return
      }
      await db.volumes.update(card.volume.id, { ...card.patch, updatedAt: now() })
      setCards((list) => list.map((c, i) => (i === idx ? { ...c, adopted: true } : c)))
      toast(`已补第 ${card.volume.index} 卷 ${card.filled} 格卷纲；采纳后请自己改一版。`, 'ok')
    } catch (e) {
      noteError(e, 'outline-ai-adopt')
      toast('采纳失败，卷纲没有写进本机；再试一次', 'error')
    }
  }

  const drop = (idx: number) => setCards((list) => list.filter((_, i) => i !== idx))

  const runReview = async () => {
    setReviewing(true)
    setErr('')
    setCards([])
    try {
      setReviews(await generateOutlineReview(ai, project, dir, volumes))
    } catch (e) {
      setReviews([])
      setErr((e as AiError).message || '请求失败')
    } finally {
      setReviewing(false)
    }
  }

  if (!health.ok) {
    return (
      <div className="mb-3 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-small leading-relaxed text-ink-soft/85">
        <span>AI 补卷纲 / 评审 —— AI 辅助未开启，</span>
        <Link to="/ai" className="text-brand underline decoration-brand/30">去配置 →</Link>
      </div>
    )
  }

  const reviewFields: Array<[string, keyof Pick<AiVolumeDraft, 'goal' | 'conflict' | 'climax' | 'hook'>]> = [
    ['目标', 'goal'],
    ['冲突', 'conflict'],
    ['高潮', 'climax'],
    ['钩子', 'hook'],
  ]

  return (
    <div className="mb-3 rounded-lg border border-dashed border-line bg-paper/50 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Btn
          variant="ghost"
          className="border border-line bg-surface px-2.5 py-1 text-small"
          disabled={drafting || volumes.length === 0}
          onClick={runDraft}
        >
          {drafting ? '生成中…' : 'AI 补空白卷纲'}
        </Btn>
        <Btn
          variant="ghost"
          className="border border-line bg-surface px-2.5 py-1 text-small"
          disabled={reviewing || volumes.length === 0}
          onClick={runReview}
        >
          {reviewing ? '评审中…' : 'AI 评审现有卷纲'}
        </Btn>
        <span className="text-small text-ink-soft/85">只出候选，不覆盖你手写的内容；采纳才写进卷纲。</span>
      </div>

      {err && (
        <div className="mt-2 rounded-md border border-danger-line bg-danger-bg px-2.5 py-1.5 text-small leading-relaxed text-danger-ink">
          {err}
        </div>
      )}

      {cards.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {cards.map((c, i) => (
            <li
              key={c.volume.id}
              className={`flex items-start gap-2 rounded-md border bg-surface px-2.5 py-1.5 ${
                c.adopted ? 'border-brand/30 opacity-50' : 'border-line'
              }`}
            >
              <div className="min-w-0 flex-1 text-small leading-relaxed">
                <div className="font-medium">
                  第 {c.volume.index} 卷{c.draft.title ? ` · ${c.draft.title}` : ''}
                </div>
                {reviewFields.map(([label, k]) =>
                  c.draft[k] ? (
                    <div key={k} className="mt-0.5 flex gap-1.5">
                      <span className="shrink-0 text-ink-soft/85">{label}</span>
                      <span className="min-w-0">{c.draft[k]}</span>
                    </div>
                  ) : null,
                )}
              </div>
              {c.adopted ? (
                <Badge tone="brand">已采纳</Badge>
              ) : (
                <span className="flex shrink-0 gap-1">
                  <Btn variant="primary" className="px-2 py-0.5 text-small" onClick={() => adopt(i)}>采纳补空白</Btn>
                  <Btn variant="ghost" className="px-1.5 py-0.5 text-small" onClick={() => drop(i)}>丢掉</Btn>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      {reviews.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {reviews.map((r, i) => (
            <li
              key={i}
              className="rounded-md border border-warn-line bg-warn-bg px-2.5 py-1.5 text-small leading-relaxed text-warn-ink"
            >
              <div className="font-medium">
                {r.volume}
                {r.issue ? ` · ${r.issue}` : ''}
              </div>
              {r.suggestion && <div className="mt-0.5 opacity-85">{r.suggestion}</div>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function OutlineInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  const role = useRole()
  /** 卷纲是规划产物：作者 / 编辑可写，运营 / 只读只看 */
  const canEdit = can(role, 'plan')
  const readOnly = !canEdit
  /** 卷号归一的二次确认：第一下 arm，第二下执行 */
  const [armRenumber, setArmRenumber] = useState(false)
  /** 范例卷模板选中项；空字符串表示按题材自动匹配 */
  const [tplKey, setTplKey] = useState('')
  /** 第49项：被忽略的体检项 key（项目维度持久化，忽略后不再重复提出） */
  const ignoreKey = `nf:outline-ignored:${projectId}`
  const [ignoredIssues, setIgnoredIssues] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(ignoreKey) ?? '[]') } catch { return [] }
  })
  const toggleIgnore = (key: string) =>
    setIgnoredIssues((cur) => {
      const next = cur.includes(key) ? cur.filter((x) => x !== key) : [...cur, key]
      try { localStorage.setItem(ignoreKey, JSON.stringify(next)) } catch { /* 存不下也不挡忽略 */ }
      return next
    })
  const t = now()

  const project = useLiveQuery(() => projectById(projectId), [projectId])
  const volumesRaw = useLiveQuery(() => db.volumes.where('projectId').equals(projectId).toArray(), [projectId])
  // 旧库 / 坏记录兜底：读取先把卷记录补成字段类型安全的形态，避免缺字段、类型异常崩页
  const volumes = useMemo(() => (volumesRaw ?? []).map(sanitizeVolumeRow), [volumesRaw])
  const chapters = useLiveQuery(() => chaptersOf(projectId), [projectId])
  const dir = useLiveQuery(() => db.direction.get(projectId), [projectId])
  const characters = useLiveQuery(
    () => db.characters.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  /** B3 / C-P0-3：卷里存着已删人物的 id 时，「N 人物」按活人算，多出来的单独标「失效」 */
  const aliveCharIds = useMemo(
    () => new Set((characters ?? []).map((c) => c.id).filter((x): x is number => x != null)),
    [characters],
  )

  // 命令面板 / 外链带 #vol-<id> 进来：数据就绪后滚到对应卷卡片
  useEffect(() => {
    const m = window.location.hash.match(/^#vol-(\d+)$/)
    if (!m) return
    const el = document.getElementById(`vol-${m[1]}`)
    if (el) {
      el.scrollIntoView({ block: 'center' })
      // 滚完就清 hash：否则以后任何一次重渲染都会把作者滚回这张卡片
      window.history.replaceState(null, '', window.location.pathname + window.location.search)
    }
  }, [volumes])

  /* 伏笔已经单独成页了，这里只报一个数、给一个入口 */
  const fs = useLiveQuery(
    () => db.foreshadows.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  const openFs = (fs ?? []).filter((f) => !f.resolved).length

  /* 三线对照要年表节点：只在这里读一次，年表页仍是它自己的编辑主场 */
  const timelineRows = useLiveQuery(
    () => db.timeline.where('projectId').equals(projectId).toArray(),
    [projectId],
  )

  if (!project || !volumes || !chapters) return <div className="h-40 animate-pulse rounded-xl bg-paper-deep" />

  const sorted = [...volumes].sort((a, b) => volumeSortKey(a) - volumeSortKey(b))
  const pref = readWritingPref()
  const chapterWords = chapterWordsFallback(project.chapterWords, pref.chapterWords)
  const issues = volumeLint(sorted, chapters, {
    targetWords: project.targetWords,
    chapterWords,
    volMin: pref.volMin,
    volMax: pref.volMax,
  })

  const ranged = sorted.filter((v) => chapterRange(v) != null)
  /** 有卷但一卷都没标合法区间：区间/字量类检查暂不生效，体检走「待检查」中性态 */
  const noRange = sorted.length > 0 && ranged.length === 0
  const plannedWords = ranged.reduce((s, v) => s + plannedVolumeWords(v, project.chapterWords, pref.chapterWords), 0)
  const plannedChapters = ranged.reduce((s, v) => s + (Number(v.toChapter) - Number(v.fromChapter) + 1), 0)
  /** 每卷已写 / 规划字数与完成度；卡片徽章与配比条同源取这一份 */
  const progressByVol = new Map(sorted.map((v) => [v.id, volumeProgress(v, chapters, project.chapterWords, pref.chapterWords)]))
  /** 范例卷模板：未手动切换时按题材自动匹配 */
  const tpl = VOLUME_TEMPLATES.find((t) => t.key === tplKey) ?? pickTemplate(project.genreGroup, project.subGenres)
  const fourOf = (v: (typeof sorted)[number]) =>
    [v.goal, v.conflict, v.climax, v.hook].filter((x) => (x ?? '').trim()).length
  // 收口条 / 侧栏 / 总览 / 项目库四处同一个完成口径
  const outline = outlineStatus(sorted, issues)

  const writtenIn = (from: number, to: number) =>
    chapters.filter((c) => c.index >= from && c.index <= to && (c.content ?? '').trim()).length

  const suggest = Math.max(
    2,
    Math.min(
      8,
      Math.round((project.targetWords > 0 ? project.targetWords : pref.targetWords) / VOLUME_WORDS.wordsPerVolume),
    ),
  )
  /** 结构不同，卷内节奏不同：群像多线要交汇，单元剧要收束，这里按方向页的选择给建议 */
  const advice = structureAdvice(dir)
  const brief = directionBrief(dir)

  const seedVolumes = async () => {
    if (!canEdit) return
    // 双开 / 连点兜底：已经建过卷就不再批量塞一遍重复卷号
    if ((await db.volumes.where('projectId').equals(projectId).count()) > 0) {
      toast('这本书已经有卷了，没有重复建', 'error')
      return
    }
    const t0 = now()
    try {
      await db.volumes.bulkAdd(
        Array.from({ length: suggest }, (_, i) => ({
          projectId,
          index: i + 1,
          order: i + 1,
          title: '',
          goal: '',
          conflict: '',
          climax: '',
          hook: '',
          fromChapter: null,
          toChapter: null,
          characterIds: [],
          sideLines: '',
          status: '规划中',
          tags: [],
          note: '',
          storyDayFrom: null,
          storyDayTo: null,
          createdAt: t0,
          updatedAt: t0,
        })),
      )
      toast(`建了 ${suggest} 卷，按每卷 ${wan(VOLUME_WORDS.wordsPerVolume)} 万字估的；章范围等细纲拆完再标`)
    } catch (err) {
      // 写库失败要留痕并明确提示，不能静默；成功反馈只在写进去之后给
      noteError(err, 'outline-seed')
      toast('建卷失败，没写进本机；再试一次', 'error')
    }
  }

  /** 相邻交换展示序；卷号 index 不动，归一按钮再统一重排 */
  const moveVolume = async (id: ID, dir: -1 | 1) => {
    if (readOnly) return
    const cur = [...volumes].sort((a, b) => volumeSortKey(a) - volumeSortKey(b))
    const i = cur.findIndex((v) => v.id === id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= cur.length) return
    const a = cur[i]
    const b = cur[j]
    const aOrder = volumeSortKey(a)
    const bOrder = volumeSortKey(b)
    try {
      await db.transaction('rw', db.volumes, async () => {
        await db.volumes.update(a.id!, { order: bOrder, updatedAt: now() })
        await db.volumes.update(b.id!, { order: aOrder, updatedAt: now() })
      })
    } catch (err) {
      noteError(err, 'outline-move')
      toast('卷顺序没写进本机；再试一次', 'error')
    }
  }

  /** 一键归一：按当前展示序把卷号与展示序重置为 1..n，消除空洞 */
  const renumber = async () => {
    if (readOnly) return
    const plan = renumberVolumes(sorted)
    try {
      await db.transaction('rw', db.volumes, async () => {
        for (const p of plan) {
          await db.volumes.update(p.id, { index: p.index, order: p.order, updatedAt: now() })
        }
      })
      toast(`卷号已按当前顺序归一为 1–${plan.length}`)
    } catch (err) {
      noteError(err, 'outline-renumber')
      toast('卷号归一失败，没写进本机；再试一次', 'error')
    }
  }

  const onRenumberClick = async () => {
    if (!armRenumber) {
      setArmRenumber(true)
      return
    }
    setArmRenumber(false)
    await renumber()
  }

  /** 新卷默认行；序号交给下面的事务版 onAdd 在库里重查后覆盖 */
  const makeVolumeDefault = (rows: VolumeRow[]): Omit<VolumeRow, 'id'> => ({
    projectId,
    index: rows.length + 1,
    order: rows.length + 1,
    title: '',
    goal: '',
    conflict: '',
    climax: '',
    hook: '',
    fromChapter: null,
    toChapter: null,
    characterIds: [],
    sideLines: '',
    status: '规划中',
    tags: [],
    note: '',
    storyDayFrom: null,
    storyDayTo: null,
    createdAt: t,
    updatedAt: t,
  })

  /** 卷号必须进事务重查：双开同时「加一卷」拿 rows.length+1 会撞出重复卷号 */
  const addVolume = async (rows: VolumeRow[]) => {
    if (readOnly) return
    try {
      await db.transaction('rw', db.volumes, async () => {
        const fresh = await db.volumes.where('projectId').equals(projectId).toArray()
        const next = fresh.reduce((m, v) => Math.max(m, Number(v.index) || 0), 0) + 1
        await db.volumes.add({ ...makeVolumeDefault(rows), index: next, order: next } as VolumeRow)
      })
    } catch (err) {
      noteError(err, 'outline-add')
      toast('加卷失败，没写进本机；再试一次', 'error')
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        step="④"
        title="大纲"
        desc="长篇按分卷写，每卷四件事：卷目标 / 卷内冲突 / 卷末高潮 / 卷末钩子。伏笔有自己的簿子 —— 只写在脑子里的伏笔，60 万字时自己都会忘。"
        actions={
          <div className="flex items-center gap-1.5">
            {readOnly && <Badge tone="warn">只读 · {role}</Badge>}
            <Badge>{sorted.length} 卷</Badge>
            {plannedChapters > 0 && <Badge tone="muted">{plannedChapters} 章 · 约 {wan(plannedWords)}字</Badge>}
          </div>
        }
      />

      {/* 方向与排卷建议：方向摘要 + 排卷建议合并一条，建议明细折叠（D3） */}
      {(brief.filled || advice) && (
        <section className="rounded-xl border border-line/70 bg-surface/60 px-3.5 py-3">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="shrink-0 text-small font-medium text-ink">方向与排卷建议</span>
            {brief.filled && (
              <span className="min-w-0 flex-1 leading-relaxed text-ink/85">{brief.line}</span>
            )}
            <Link to={DIRECTION_ROUTE} className="shrink-0 text-small text-brand/85 hover:underline">
              改方向
            </Link>
          </div>
          {advice && (
            <details className="mt-1.5">
              <summary className="cursor-pointer select-none text-small leading-relaxed text-ink-soft/85">
                按「{advice.structure}」排卷 · {advice.headline}
              </summary>
              <ul className="mt-1.5 space-y-1 text-small leading-[1.7] text-ink/85">
                {advice.points.map((p) => (
                  <li key={p} className="flex gap-1.5">
                    <span className="shrink-0 text-ink-soft/85">·</span>
                    <span className="min-w-0">{p}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-small text-ink-soft/85">
                现在 {sorted.length} 卷 · 单卷 {wan(VOLUME_WORDS.idealMin)}–{wan(VOLUME_WORDS.idealMax)} 万字 · 四件事（目标 / 冲突 / 高潮 / 钩子）缺一件，分卷体检会报
              </p>
            </details>
          )}
        </section>
      )}

      <Section
        title="分卷体检"
        desc="机器只查数得出来的事：章范围有没有重叠、空档，卷的字量配比，四件事写全没有。"
        actions={sorted.length === 0 ? undefined : (
          <span className="text-small text-ink-soft">
            {noRange && <span className="mr-2">待检查</span>}
            {issues.filter((i) => !ignoredIssues.includes(i.key) && i.level === 'red').length} 红 · {issues.filter((i) => !ignoredIssues.includes(i.key) && i.level === 'yellow').length} 黄
          </span>
        )}
      >
        {sorted.length === 0 ? (
          <EmptyHint>还没有卷。先按目标字数把卷数定下来，再往里填四件事。</EmptyHint>
        ) : issues.length === 0 && !noRange ? (
          <div className="rounded-lg border border-brand/25 bg-brand/[0.05] px-3 py-2 text-small leading-relaxed text-ink-soft">
            没有发现结构问题：章范围接得上，卷的字量在合理区间，四件事也都写了。
          </div>
        ) : (
          <div className="space-y-2">
            {noRange && (
              <div className="rounded-lg border border-line/70 bg-paper-deep/35 px-3 py-2 text-small leading-relaxed text-ink-soft">
                <Badge tone="muted">待检查</Badge>{' '}
                还没标章范围，区间重叠 / 空档 / 字量配比这几项暂不生效；先填起始章 / 结束章。
              </div>
            )}
            {issues.filter((i) => !ignoredIssues.includes(i.key)).length > 0 ? (
              issues.filter((i) => !ignoredIssues.includes(i.key)).map((i) => (
                <div
                  key={i.key}
                  className={`rounded-lg border px-3 py-2 text-small leading-relaxed ${
                    i.level === 'red' ? 'border-danger-line bg-danger-bg text-danger-ink-strong' : 'border-warn-line bg-warn-bg text-warn-ink'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={i.level === 'red' ? 'danger' : 'warn'}>{i.level === 'red' ? '矛盾' : '注意'}</Badge>
                    <span className="font-medium">{i.title}</span>
                    {/* 第49项：忽略后不再重复提出；可恢复 */}
                    <button
                      type="button"
                      onClick={() => toggleIgnore(i.key)}
                      className="ml-auto text-small text-ink-soft/70 underline decoration-dotted underline-offset-2 hover:text-ink"
                    >
                      忽略
                    </button>
                  </div>
                  <p className="mt-1 opacity-80">{i.detail}</p>
                </div>
              ))
            ) : (
              <div className="text-small text-ink-soft">四件事都写了；标完章范围再查区间与字量。</div>
            )}
            {ignoredIssues.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1 text-small text-ink-soft/85">
                <span>已忽略 {ignoredIssues.filter((k) => issues.some((i) => i.key === k)).length} 项</span>
                <button
                  type="button"
                  onClick={() => {
                    const next: string[] = []
                    try { localStorage.setItem(ignoreKey, JSON.stringify(next)) } catch { /* 忽略 */ }
                    setIgnoredIssues(next)
                  }}
                  className="text-brand/85 hover:text-brand"
                >
                  全部恢复
                </button>
              </div>
            )}
          </div>
        )}
      </Section>

      {/* 三线对照（0.1.87）：卷 / 年表 / 伏笔一条轴。放这里是因为紧挨着分卷体检 —— 体检说「区间有问题」，这张图说「区间里的伏笔收没收」 */}
      <Section
        title="三线对照"
        desc="卷是区间，年表节点是点，伏笔从埋设章画到回收章 —— 三条摆在同一条章号轴上，才看得出哪一卷埋得多、收得少。没标章号的不上轴，只在下面报数。"
        actions={
          <>
            <Link to="/timeline" className="text-small text-brand hover:underline">
              年表 →
            </Link>
            <Link to="/foreshadows" className="text-small text-brand hover:underline">
              伏笔簿 →
            </Link>
          </>
        }
      >
        <ThreeLane
          volumes={sorted}
          timeline={timelineRows ?? []}
          foreshadows={fs ?? []}
          chapters={chapters}
          progress={writtenProgress(chapters)}
        />
      </Section>

      <Section
        title="分卷大纲"
        desc={`每卷 ${wan(VOLUME_WORDS.idealMin)}–${wan(VOLUME_WORDS.idealMax)} 万字，卷末必须有大高潮。填了「起始章 / 结束章」之后，导出就能按卷拆文件。`}
        actions={
          <>
            <Link to="/characters" className="text-small text-brand hover:underline">
              人物谱 →
            </Link>
            {!readOnly && sorted.length > 1 ? (
              <button
                type="button"
                onClick={onRenumberClick}
                title="按当前上下顺序，把卷号重置为 1、2、3…，消除中间空洞"
                className={`text-small underline decoration-line underline-offset-2 hover:text-ink ${
                  armRenumber ? 'text-danger-ink' : 'text-ink-soft'
                }`}
              >
                {armRenumber ? '再点一次确认归一' : '卷号重排归一'}
              </button>
            ) : null}
          </>
        }
      >
        {ranged.length > 0 && (
          <div className="mb-3">
            <div className="mb-1.5 flex items-center justify-between text-small text-ink-soft">
              <span>章量配比（按章数等比例）</span>
              <span>合计 {plannedChapters} 章 · 约 {wan(plannedWords)} 字</span>
            </div>
            <div
              role="group"
              aria-label={`各卷章量配比，合计 ${plannedChapters} 章`}
              className="flex h-8 overflow-hidden rounded-lg border border-line"
            >
              {ranged.map((v) => {
                const n = Number(v.toChapter) - Number(v.fromChapter) + 1
                const wrote = writtenIn(Number(v.fromChapter), Number(v.toChapter))
                const prog = progressByVol.get(v.id)
                const label = `第 ${v.index} 卷：${n} 章，已写 ${wrote} 章，完成 ${prog?.pct ?? 0}%`
                return (
                  <div
                    key={v.id}
                    role="listitem"
                    tabIndex={0}
                    aria-label={label}
                    style={{ flex: `${Math.max(n, 1)} 1 0%` }}
                    title={`第 ${v.index} 卷 · 第 ${v.fromChapter}–${v.toChapter} 章 · ${n} 章 · 已写 ${wrote} 章 · 已写 ${(prog?.written ?? 0).toLocaleString()} 字 / 规划 ${wan(prog?.planned ?? 0)} 字 · ${prog?.pct ?? 0}%`}
                    className="flex min-w-0 flex-col items-center justify-center border-r border-line bg-brand/8 px-1 text-small leading-tight text-ink-soft last:border-r-0 hover:bg-brand/14 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand"
                  >
                    <span className="truncate font-medium text-ink">第 {v.index} 卷</span>
                    <span className="truncate">
                      {n} 章{wrote > 0 ? ` · 写 ${wrote}` : ''}
                      {prog && prog.planned > 0 ? ` · ${prog.pct}%` : ''}
                    </span>
                  </div>
                )
              })}
            </div>
            {/* 第48项：配比条图例配文字，不只靠颜色；Tab 可聚焦每段读到章数/进度 */}
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-ink-soft/85">
              <span className="inline-flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-sm bg-brand/20" />每卷占比 = 章数</span>
              <span>段内文字为「卷号 / 章数 / 已写 / 完成%」</span>
              <span className="text-ink-soft/70">Tab 聚焦每段可听读完整数据</span>
            </div>
          </div>
        )}

        {/* 第48项：分卷健康摘要卡 —— 直接判断「先看哪一卷」 */}
        {ranged.length > 0 && (
          <div className="mb-3">
            <div className="mb-1.5 text-small font-medium text-ink-soft/85">先看哪一卷</div>
            <div className="grid gap-2 grid-cols-2 xl:grid-cols-3">
              {ranged.map((v) => {
                const prog = progressByVol.get(v.id)
                const four = fourOf(v)
                const pct = prog?.pct ?? 0
                const needAttention = four < 4 || (Number(v.toChapter) - Number(v.fromChapter) + 1 > 20 && pct < 30)
                return (
                  <a
                    key={v.id}
                    href={`#vol-${v.id}`}
                    className={`rounded-lg border px-2.5 py-2 text-small transition-colors ${
                      needAttention
                        ? 'border-warn-line bg-warn-bg/40 hover:border-warn-line-strong'
                        : 'border-line bg-surface hover:border-brand/35'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <b className="font-medium text-ink">第 {v.index} 卷</b>
                      <span className="tabular-nums text-ink-soft/85">{pct}%</span>
                    </div>
                    <div className="mt-0.5 text-ink-soft/85">
                      四件 {four}/4 · 已写 {prog?.written?.toLocaleString() ?? '0'} 字
                    </div>
                    <div className={`mt-0.5 ${needAttention ? 'text-warn-ink-soft' : 'text-brand/80'}`}>
                      {needAttention ? '先看：四件事或进度待补' : '结构齐，进度正常'}
                    </div>
                  </a>
                )
              })}
            </div>
          </div>
        )}

        <OutlineAiPanel project={project} dir={dir} volumes={sorted} canEdit={canEdit} />

        {sorted.length === 0 && !readOnly && (
          <button
            onClick={seedVolumes}
            className="mb-3 flex w-full items-center justify-between gap-3 rounded-xl border border-dashed border-line bg-surface px-3.5 py-2.5 text-left transition hover:border-brand/45"
          >
            <span className="min-w-0">
              <span className="block text-small font-medium text-ink">按目标字数先建 {suggest} 卷</span>
              <span className="mt-0.5 block text-small text-ink-soft">
                目标 {wan(project.targetWords)}字，按每卷 {wan(VOLUME_WORDS.wordsPerVolume)} 万字估；四件事和章范围都空着，慢慢填
              </span>
              <span className="mt-0.5 block text-small text-ink-soft/70">
                目标字数 / 单章字数留空时，按 {wan(pref.targetWords)} 字、{pref.chapterWords} 字/章兜底估算；可在设置 · 写作偏好里改。
              </span>
            </span>
            <span className="shrink-0 text-small text-brand">建 {suggest} 卷 →</span>
          </button>
        )}

        {sorted.length === 0 && (
          <details className="mb-3 rounded-xl border border-line bg-surface px-3.5 py-2.5">
            <summary className="cursor-pointer text-small font-medium text-ink">看一卷范例怎么填</summary>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {VOLUME_TEMPLATES.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTplKey(t.key)}
                  className={`rounded-md border px-2 py-1 text-small transition ${
                    t.key === tpl.key
                      ? 'border-brand/40 bg-brand/8 text-brand'
                      : 'border-line text-ink-soft hover:border-ink-soft/35'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div className="mt-2 text-small leading-relaxed text-ink-soft">
              <div className="font-medium text-ink">
                {tpl.example.title} · {tpl.blurb}
              </div>
              <div className="mt-1">目标：{tpl.example.goal}</div>
              <div>冲突：{tpl.example.conflict}</div>
              <div>高潮：{tpl.example.climax}</div>
              <div>钩子：{tpl.example.hook}</div>
              <div className="mt-1 text-ink-soft/70">范例只作参照，不替你写剧情。</div>
            </div>
          </details>
        )}

        <EntityList
          table={db.volumes}
          projectId={projectId}
          fields={volumeFields}
          readOnly={readOnly}
          titleKey="title"
          addLabel="加一卷"
          onReorder={moveVolume}
          onAdd={addVolume}
          cardId={(v) => `vol-${v.id}`}
          rowAside={
            readOnly
              ? undefined
              : (draft, patch) => (
                  <VolumeMaterial
                    projectId={projectId}
                    row={draft as unknown as Record<string, unknown>}
                    patch={patch}
                  />
                )
          }
          searchable
          collapsible
          bulk
          characters={characters ?? []}
          makeDefault={makeVolumeDefault}
          badge={(d) => {
            const v = d as VolumeRow
            const filled = fourOf(v as (typeof sorted)[number])
            const prog = progressByVol.get(d.id)
            const picked = splitIds(Array.isArray(v.characterIds) ? v.characterIds : [], aliveCharIds)
            return (
              <>
                <Badge>
                  {d.fromChapter && d.toChapter ? `${d.fromChapter}–${d.toChapter} 章` : '没标章范围'}
                </Badge>
                <Badge tone={filled === 4 ? 'brand' : 'warn'}>四件 {filled}/4</Badge>
                {v.status && <Badge tone="muted">{v.status}</Badge>}
                {picked.alive.length > 0 && <Badge tone="neutral">{picked.alive.length} 人物</Badge>}
                {picked.dangling.length > 0 && (
                  <Badge tone="warn" title="名单里存着已删人物的 id：数字按活人算，重选一次即可清掉">
                    失效 {picked.dangling.length}
                  </Badge>
                )}
                {prog && prog.planned > 0 && (
                  <Badge tone={prog.pct >= 100 ? 'brand' : 'muted'}>
                    {prog.written.toLocaleString()} / {wan(prog.planned)} 字 · {prog.pct}%
                  </Badge>
                )}
              </>
            )
          }}
          empty="先定卷数与每卷目标。三幕式只适合短篇，长篇用分卷。"
        />
      </Section>

      {/* 伏笔跳链压为一行入口：未回收数保留，不再独占一屏 Section（D1） */}
      <Link
        to="/foreshadows"
        className="flex items-center justify-between gap-3 rounded-xl border border-line/60 bg-surface/50 px-3.5 py-2.5 transition-[border-color,background-color] hover:border-brand/45 hover:bg-paper/60"
      >
        <span className="min-w-0 text-small leading-relaxed text-ink/85">
          伏笔：{openFs ? `${openFs} 条还等着回收` : fs?.length ? '全收干净了' : '还没埋过伏笔'}
          {fs?.length ? `（共 ${fs.length} 条）` : ''}
        </span>
        <span className="shrink-0 text-small font-medium text-brand">去伏笔簿 →</span>
      </Link>

      {readOnly && (
        <div
          role="status"
          className="panel px-3.5 py-2.5 text-small leading-relaxed text-ink-soft"
        >
          当前身份「{role}」只能查看大纲：卷目标 / 冲突 / 高潮 / 钩子不能改，新增、删除、建卷都在写库前再拦一次。
          {ROLE_HINT[role]} 要改卷纲，在「协作与权限」切回作者。
        </div>
      )}

      <NextStepBar
        step="④ 大纲"
        items={[
          { label: '分卷', ok: outline.started },
          { label: '每卷四件事', ok: outline.fourDone },
          { label: '章范围', ok: outline.allRanged },
          { label: '章范围不打架', ok: outline.blocking === 0 },
        ]}
        hard
        blocking={outline.blocking}
        to="/chapters"
        nextLabel="⑤ 细纲"
        note="卷和伏笔定完就能拆章。大纲不求细，求方向不漂 —— 逐章落点在细纲里做。红线与缺口由体检区逐条列出。"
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

