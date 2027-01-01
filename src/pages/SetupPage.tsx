import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import type { Project } from '../db/types'
import { CHANNELS, GENRE_GROUPS, SUB_GENRES, type ChannelDef } from '../lib/options'
import { channelsFor, profileOf, tagsFor } from '../lib/genreProfile'
import { capacity } from '../lib/ops'
import { benchmarkStats } from '../lib/verify'
import { PITCH_GOOD, PITCH_MAX, PITCH_MIN, topicStatus } from '../lib/topic'
import { registerFlusher } from '../lib/flush'
import { changedProjectFields, conflictedProjectFields } from '../lib/projectConflict'
import { toast } from '../lib/toast'
import { isReadOnly } from '../lib/permission'
import { useRole } from '../lib/useRole'
import { copyText, topicCardText } from '../lib/topicCard'
import { examplesFor } from '../lib/pitchExamples'
import { useApp } from '../store/app'
import { RequireProject } from '../components/RequireProject'
import { TagInput } from '../components/TagInput'
import { TopicEvidence } from '../components/TopicEvidence'
import { emptyBoard, normalizeBoard, topicGate, type TopicBoard } from '../lib/topicBoard'
import { NextStepBar } from '../components/NextStepBar'
import { PageSkeleton, Badge, Checkbox, Chip, Field, Input, PageHeader, ProgressRing, Section, Select, Textarea } from '../components/ui'

type CheckState = 'ok' | 'bad' | 'empty'

const SETUP_FIELD_CN: Partial<Record<keyof Project, string>> = {
  title: '书名',
  genreGroup: '大类',
  subGenres: '子类',
  tags: '标签',
  topicLine: '一句话题材描述',
  pitch: '核心卖点',
  pitchChecks: '卖点验收线',
  channel: '频道',
  targetWords: '目标总字数',
  chapterWords: '单章字数',
  dailyWords: '日更字数',
  stockWords: '现有存稿字数',
  startDate: '开更日期',
}

const fieldNames = (keys: (keyof Project)[]) => {
  const names = keys.slice(0, 3).map((k) => SETUP_FIELD_CN[k] ?? '其他字段')
  return `${names.join('、')}${keys.length > 3 ? ` 等 ${keys.length} 项` : ''}`
}

type SetupConflict = {
  row: Project
  /** 对方改过的字段 */
  fields: (keyof Project)[]
  /** 两边都在改、继续保存会互相覆盖的字段 */
  overlap: (keyof Project)[]
  at: number
}

/**
 * 体检项有三种状态，不是两种：
 * 没填（○ 中性）、填了但不合格（✗ 红）、合格（✓ 绿）。
 * 以前空表和填错都标红叉，新书一进来就是五个红叉，像被骂了一顿。
 */
function Check({
  state,
  children,
  onClick,
}: {
  state: CheckState
  children: ReactNode
  /** 没过的项可点：滚到对应输入框并聚焦 */
  onClick?: () => void
}) {
  const mark = state === 'ok' ? '✓' : state === 'bad' ? '✗' : '○'
  const markColor = state === 'ok' ? 'text-brand' : state === 'bad' ? 'text-danger-ink' : 'text-ink-soft/60'
  const textColor = state === 'ok' ? 'text-ink-soft' : state === 'bad' ? 'text-danger-ink' : 'text-ink-soft/85'
  const inner = (
    <>
      <span className={markColor}>{mark}</span>
      <span className={textColor}>{children}</span>
    </>
  )
  if (!onClick) return <div className="flex items-start gap-2 text-small leading-relaxed">{inner}</div>
  return (
    <button
      type="button"
      onClick={onClick}
      title="跳到这一项"
      className="min-h-7 flex w-full items-start gap-2 rounded-md text-left text-small leading-relaxed transition-colors hover:bg-brand/[0.05] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/45"
    >
      {inner}
    </button>
  )
}

/** 字数这类数字没人愿意一个个敲：给几档常见的，点一下就行 */
function Presets({ list, onPick, suffix }: { list: number[]; onPick: (v: number) => void; suffix?: string }) {
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5">
      {list.map((v) => (
        <button
          key={v}
          type="button"
          data-testid="preset-pill"
          onClick={() => onPick(v)}
          className="min-h-7 rounded-md border border-line bg-paper/60 px-2 text-small tabular-nums text-ink-soft transition-[color,background-color,border-color] hover:border-brand/45 hover:text-brand py-0.5"
        >
          {v >= 10000 ? `${v / 10000} 万` : v.toLocaleString()}
          {suffix}
        </button>
      ))}
    </div>
  )
}

/**
 * 大数字按「万」填：库里仍存字数（2000000），输入框只认 200。
 * 本地文本状态是为了让「12.」这种中间态不被立刻改写成「12」。
 */
function WanInput({
  value,
  max,
  label,
  onCommit,
}: {
  value: number
  max: number
  label: string
  onCommit: (n: number) => void
}) {
  const fmt = (n: number) => (n > 0 ? String(Math.round((n / 10000) * 100) / 100) : '')
  const [text, setText] = useState(fmt(value))
  useEffect(() => {
    // 外部改了值（套模板 / 撤销 / 预设）才回写文本；自己敲的不打断
    const parsed = Number(text)
    const asWords = Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 10000) : 0
    if (asWords !== value) setText(fmt(value))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])
  return (
    <div className="relative">
      <Input
        type="number"
        min={0}
        step={0.5}
        inputMode="decimal"
        aria-label={label}
        value={text}
        onChange={(e) => {
          const raw = e.target.value
          setText(raw)
          const n = Number(raw)
          onCommit(Number.isFinite(n) && n > 0 ? Math.min(max, Math.round(n * 10000)) : 0)
        }}
        className="pr-9"
      />
      <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-small text-ink-soft/85">万</span>
    </div>
  )
}

/**
 * 卖点三条验收线：软件判不了好坏，但可以记住你勾过哪几条。
 * 存 key 不存文案：以后改措辞，老勾选不会因为对不上字而全丢。
 */
const PITCH_LINES = [
  { key: 'why', label: '陌生人听完会追问「然后呢」' },
  { key: 'conflicts', label: '这一句能反推出 20 个以上具体冲突' },
  { key: 'different', label: '能和榜单前 20 名指出一处不同' },
] as const

type PitchKey = (typeof PITCH_LINES)[number]['key']
const PITCH_KEYS = new Set<string>(PITCH_LINES.map((x) => x.key))

/** 旧版本把勾选存在 localStorage（存的是文案）：只读一次，搬进项目行后删掉 */
function legacyPitchChecks(projectId: number): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(`novel-forge-pitch-check-${projectId}`) ?? '[]') as unknown
    if (!Array.isArray(raw)) return []
    return [
      ...new Set(
        raw
          .map((x) => {
            if (typeof x !== 'string') return ''
            if (PITCH_KEYS.has(x)) return x
            return PITCH_LINES.find((l) => l.label === x)?.key ?? ''
          })
          .filter(Boolean),
      ),
    ]
  } catch {
    return []
  }
}


/** 数字输入的硬边界：不夹住就会出现「2848 年写完」和 NaN-NaN */
const MAX_TARGET_WORDS = 20_000_000
const MAX_CHAPTER_WORDS = 10_000
const MAX_DAILY_WORDS = 50_000

function toInt(raw: string, max: number): number {
  const n = Math.floor(Number(raw))
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.min(max, n)
}

/**
 * 老库 / 云端同步过来的行可能缺字段（pitch、tags 都没有）。
 * 直接 .trim() 会把整页炸成白屏，这里先补齐再进表单。
 */
function normalizeProject(p: Project): Project {
  return {
    ...p,
    subGenres: Array.isArray(p.subGenres) ? p.subGenres : [],
    tags: Array.isArray(p.tags) ? p.tags : [],
    pitch: typeof p.pitch === 'string' ? p.pitch : '',
    pitchChecks: Array.isArray(p.pitchChecks) ? [...new Set(p.pitchChecks.filter((k) => PITCH_KEYS.has(k)))] : [],
    topicLine: typeof p.topicLine === 'string' ? p.topicLine : '',
    targetWords: Number(p.targetWords) || 0,
    chapterWords: Number(p.chapterWords) || 0,
    dailyWords: Number(p.dailyWords) || 0,
    stockWords: Number(p.stockWords) || 0,
    channel: typeof p.channel === 'string' ? p.channel : '',
    genreGroup: typeof p.genreGroup === 'string' ? p.genreGroup : '',
  }
}

/** 频道指标不是人人都懂：把首订、追订这些词摊开，别让新人靠猜 */
function ChannelGlossary({ def }: { def: ChannelDef }) {
  return (
    <details className="mt-2 border-t border-line/70 pt-2">
      <summary className="cursor-pointer text-small text-ink-soft marker:text-ink-soft/60">
        这些指标什么意思？
      </summary>
      <dl className="mt-1.5 space-y-1">
        {def.glossary.map((g) => (
          <div key={g.term} className="text-small leading-relaxed">
            <dt className="inline font-medium text-ink">{g.term}</dt>
            <dd className="inline text-ink-soft">：{g.note}</dd>
          </div>
        ))}
      </dl>
    </details>
  )
}

/** 常用词一次说清：这些词后面每一步都会反复出现，第一次遇到不该靠猜 */
function SetupInner() {
  const navigate = useNavigate()
  const id = useApp((s) => s.currentProjectId)!
  const project = useLiveQuery(() => db.projects.get(id), [id])
  /** 市场证据（扫榜 / 避雷，外加不再展示的旧四环分数）：单独一张表，一条项目一行 */
  const boardRow = useLiveQuery(() => db.topicBoards.get(id), [id])
  /** 对标复用对标页的 benchmarks 表，不在这页重复录入：整行取回来，本数与字数中位一次算完 */
  const benchRows = useLiveQuery(() => db.benchmarks.where('projectId').equals(id).toArray(), [id]) ?? []
  const benchCount = benchRows.length

  const [draft, setDraft] = useState<Project | null>(null)
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')

  const dirty = useRef(false)
  const pending = useRef<Partial<Project>>({})
  const timer = useRef<number | undefined>(undefined)
  const savedTimer = useRef<number | undefined>(undefined)
  const alive = useRef(true)
  const errored = useRef(false)
  /** 记住每个大类上次选的子类：玄幻→都市→玄幻，切回来还能接上 */
  const subCache = useRef<Record<string, string[]>>({})
  const readonlyWarned = useRef(false)
  /** 上一次看到的库版本：用来算「别人改了哪些字段」 */
  const baseRef = useRef<Project | null>(null)
  /** 自己刚写进去的 updatedAt：不能把自己的写当成「别人改的」 */
  const ownStamps = useRef<Set<number>>(new Set())
  /** 自己写入的时间戳必须单调：同一毫秒连写、时钟回拨都不会撞号 */
  const lastStamp = useRef(0)
  const nextStamp = () => {
    const s = Math.max(Date.now(), lastStamp.current + 1)
    lastStamp.current = s
    return s
  }
  const conflictRef = useRef(false)
  const [conflict, setConflict] = useState<SetupConflict | null>(null)
  /** 复制选题卡刚成功：按钮文字短暂变成「已复制」 */
  const [copied, setCopied] = useState(false)
  /** 卖点示例抽屉 */
  const [examplesOpen, setExamplesOpen] = useState(false)

  /**
   * 另一个窗口 / 另一台设备改了同一本书。
   *
   * 不能像以前那样「正在打字就整个忽略」：对方改的是另一个字段时，应该悄悄并进来；
   * 改的是同一个字段时，停下来让人选，而不是等 350ms 后互相覆盖。
   */
  useEffect(() => {
    if (!project) return
    const prev = baseRef.current
    baseRef.current = project
    if (!prev) {
      // 老版本把三条验收线放在 localStorage：第一次打开时搬进项目行，成功后再删旧键
      const legacy = Array.isArray(project.pitchChecks) ? [] : legacyPitchChecks(project.id!)
      if (legacy.length) {
        const stamp = nextStamp()
        ownStamps.current.add(stamp)
        const key = `novel-forge-pitch-check-${project.id}`
        void db.projects
          .update(project.id!, { pitchChecks: legacy, updatedAt: stamp })
          .then(() => localStorage.removeItem(key))
          .catch(() => undefined)
        if (!dirty.current) setDraft(normalizeProject({ ...project, pitchChecks: legacy }))
        return
      }
      if (!dirty.current) setDraft(normalizeProject(project))
      return
    }

    const at = project.updatedAt ?? 0
    if (ownStamps.current.has(at)) {
      // liveQuery 可能合并多次写，只留最新一条会攒下旧记号；顺手清掉 <= 这一版的
      for (const s of ownStamps.current) if (s <= at) ownStamps.current.delete(s)
      // 自己的写回来了：没新改动就跟上（normalize 会补默认值），还在打就保持手里的稿
      if (!dirty.current && !Object.keys(pending.current).length) setDraft(normalizeProject(project))
      return
    }
    if (at <= (prev.updatedAt ?? 0)) return

    const changed = changedProjectFields(prev, project)
    if (!changed.length) return

    const localKeys = Object.keys(pending.current) as (keyof Project)[]
    if (!dirty.current || !localKeys.length) {
      setDraft(normalizeProject(project))
      if (conflictRef.current) {
        conflictRef.current = false
        setConflict(null)
      }
      return
    }

    // 对方改的和你手里改的不重叠：并进来，不用打扰。
    // 大类/子类算一组：只改其中一个也算撞车，否则会拼出「玄幻 + 都市异能」这种非法组合。
    const overlap = conflictedProjectFields(changed, localKeys)
    if (!overlap.length) {
      const incoming = Object.fromEntries(changed.map((k) => [k, project[k]])) as Partial<Project>
      setDraft((d) => (d ? { ...d, ...incoming } : normalizeProject(project)))
      return
    }

    // 真冲突：停掉自动保存，把「改了哪些字段」摆到桌面上
    window.clearTimeout(timer.current)
    conflictRef.current = true
    setSaveState('idle')
    setConflict((c) => ({
      row: project,
      fields: [...new Set([...(c?.fields ?? []), ...changed])],
      overlap: [...new Set([...(c?.overlap ?? []), ...overlap])],
      at: project.updatedAt,
    }))
  }, [project])

  /**
   * 把攒着的改动立刻写库。三个地方会调它：350ms 防抖到点、卸载、关页钩子。
   * 失败不抛给调用方，而是把改动放回 pending，并让 Hero 显示「保存失败 · 重试」。
   */
  const flush = useCallback(async (force = false) => {
    window.clearTimeout(timer.current)
    // 冲突没解决时不自动写：先让人选「用谁的」，别 350ms 后悄悄盖掉对方
    if (conflictRef.current && !force) return
    const changes = { ...pending.current }
    if (!Object.keys(changes).length) return
    pending.current = {}
    const stamp = nextStamp()
    ownStamps.current.add(stamp)
    try {
      const n = await db.projects.update(id, { ...changes, updatedAt: stamp })
      if (!n) throw new Error('project-missing')
      dirty.current = false
      errored.current = false
      if (alive.current) {
        setSaveState('saved')
        window.clearTimeout(savedTimer.current)
        savedTimer.current = window.setTimeout(() => {
          if (alive.current) setSaveState('idle')
        }, 4000)
      }
    } catch {
      ownStamps.current.delete(stamp)
      // 写失败也要把这一笔留住，下一次输入、点重试、关页都还会再写
      pending.current = { ...changes, ...pending.current }
      if (alive.current) setSaveState('error')
      if (!errored.current) {
        errored.current = true
        toast('保存失败：改动还留在本地，点「重试」再写一次', 'error')
      }
    }
  }, [id])

  useEffect(() => {
    alive.current = true
    const off = registerFlusher(() => flush())
    return () => {
      alive.current = false
      off()
      window.clearTimeout(timer.current)
      window.clearTimeout(savedTimer.current)
      // 只 clearTimeout 会把最后 350ms 内的输入直接吞掉：卸载前必须落库
      void flush()
    }
  }, [flush])
  // Ctrl/⌘+Z 只在「焦点不在输入框」时接管：在 textarea 里它必须留给浏览器自己的撤销
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey) return
      if (e.key.toLowerCase() !== 'z') return
      const t = e.target as HTMLElement | null
      const tag = t?.tagName?.toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || t?.isContentEditable) return
      if (!undoRef.current) return
      e.preventDefault()
      restoreRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  // 示例抽屉：打开时焦点进来，Tab 圈在抽屉里，Esc 关掉后焦点回到触发按钮
  useEffect(() => {
    if (!examplesOpen) return
    const panel = sheetRef.current
    const prev = document.activeElement as HTMLElement | null
    const focusables = () =>
      Array.from(
        panel?.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      ).filter((el) => !el.hasAttribute('disabled'))
    focusables()[0]?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExamplesOpen(false)
        return
      }
      if (e.key !== 'Tab') return
      const list = focusables()
      if (!list.length) return
      const first = list[0]
      const last = list[list.length - 1]
      const active = document.activeElement
      if (e.shiftKey && (active === first || !panel?.contains(active as Node))) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && (active === last || !panel?.contains(active as Node))) {
        e.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      prev?.focus?.()
    }
  }, [examplesOpen])

  /** 只读身份：一行都不许写。拦在写入口，不靠在每个控件上撒 disabled —— 漏一个就是静默丢稿 */
  const readOnly = isReadOnly(useRole())
  const patch = (p: Partial<Project>) => {
    if (readOnly) {
      if (!readonlyWarned.current) {
        readonlyWarned.current = true
        toast('当前身份是只读，改动没有保存。要改稿请让这本书的所有者把你的权限改成作者。', 'error')
      }
      return
    }
    setDraft((d) => (d ? { ...d, ...p } : d))
    pending.current = { ...pending.current, ...p }
    dirty.current = true
    setSaveState('saving')
    window.clearTimeout(timer.current)
    // 冲突未解决时只改手里的稿，不再排自动保存；人一选就立刻写
    if (conflictRef.current) {
      setSaveState('idle')
      return
    }
    timer.current = window.setTimeout(() => {
      void flush()
    }, 350)
  }
  /**
   * 撤销：只对「结构性变更」生效（换大类丢子类、插骨架动卖点）。
   * 快照整份表单，撤销时原样 patch 回去 —— 走同一条防抖与保存链路，不另开写入口。
   * 期限由 toast 决定（6 秒），过期就没得撤，避免撤到几步之前。
   */
  const undoRef = useRef<{ snapshot: Project; label: string } | null>(null)
  const restoreRef = useRef<() => void>(() => {})
  const sheetRef = useRef<HTMLDivElement>(null)
  restoreRef.current = () => {
    const u = undoRef.current
    if (!u) return
    undoRef.current = null
    patch(u.snapshot)
    toast('已撤销：' + u.label, 'ok')
  }

  /** 先记账再动：变更后 6 秒内，toast 上有「撤销」，非输入框里 Ctrl+Z 也能撤 */
  const changeWithUndo = (label: string, run: () => void) => {
    const snapshot = { ...draft! }
    run()
    undoRef.current = { snapshot, label }
    toast(label, 'info', { label: '撤销', run: () => restoreRef.current() })
  }

  /** 用我这版：把手里攒的改动立刻写进去，覆盖同名字段 */
  const keepMine = () => {
    conflictRef.current = false
    setConflict(null)
    setSaveState('saving')
    void flush(true)
  }

  /** 改用对方的：丢掉这边未保存的改动，整页换成对方那一版 */
  const takeLatest = () => {
    if (!conflict) return
    window.clearTimeout(timer.current)
    pending.current = {}
    dirty.current = false
    conflictRef.current = false
    setConflict(null)
    setDraft(normalizeProject(conflict.row))
    setSaveState('idle')
    toast('已载入另一个窗口的版本；你这边未保存的改动没有写进去', 'info')
  }

  if (!draft) return <PageSkeleton main="h-64" rows={2} />

  const subs = draft.subGenres
  // 频道与标签候选跟着题材走：言情不摆「男频付费」，都市日常不推「宗门 / 灵气复苏」。
  // 候选变了不等于数据被改：只有真的选了不属于该题材的频道，才在换题材时清空（见 changeGenre）。
  const profile = profileOf({ genreGroup: draft.genreGroup, subGenres: draft.subGenres })
  const channelOptions = channelsFor(profile)
  const tagSuggestions = tagsFor(profile)
  const channelDef = CHANNELS.find((c) => c.value === draft.channel)
  const pitchLen = draft.pitch.trim().length
  /** 三条验收线跟着项目行：换设备、换窗口都在；不再写 localStorage */
  const pitchOk = draft.pitchChecks ?? []
  const togglePitch = (key: PitchKey) => {
    const next = pitchOk.includes(key) ? pitchOk.filter((x) => x !== key) : [...pitchOk, key]
    patch({ pitchChecks: next })
  }

  /**
   * 体检项统一从 lib/topic 取：选题页、项目库徽章、九阶段、下一步路由共用一套口径。
   * 以前这里自己算一套，别处再算一套，同一本书四处四个状态。
   */
  const topic = topicStatus(draft)
  const checks = topic.checks
  const passed = topic.passed
  /** 分节完成反馈：口径与右侧体检完全一致，都从 checks 取 */
  const checkOk = (k: string) => checks.find((c) => c.key === k)?.ok ?? false
  /** 市场证据层：与表单体检分开算，互不冒充 */
  const board = normalizeBoard(boardRow ?? emptyBoard(id), id)
  const marketEvidence = { benchmarkCount: benchCount, pitchLen }
  /** 对标的实话：只显示，不进 topicGate —— 本数门槛仍是「≥ 2 本」，阈值不动 */
  const benchStats = benchmarkStats(benchRows)
  const benchSame = benchRows.filter((b) => (b.tags ?? []).some((t) => draft.tags.includes(t))).length
  const marketGate = topicGate(board, marketEvidence)
  /** 写入口统一走这里：只读身份直接吞掉，不靠给每个滑块加 disabled */
  const saveBoard = (next: TopicBoard) => {
    if (readOnly) {
      if (!readonlyWarned.current) {
        readonlyWarned.current = true
        toast('当前身份是只读，市场证据没有保存。', 'error')
      }
      return
    }
    void db.topicBoards
      .put({ ...next, projectId: id, updatedAt: Date.now() })
      .catch(() => toast('市场证据没写进本地，请再试一次', 'error'))
  }
  const genreDone = checkOk('genre') && checkOk('sub') && checkOk('tags') && checkOk('channel')
  const pitchDone = checkOk('pitch')
  const lengthDone = checkOk('target') && checkOk('length')
  /** 三步引导只在「一个字都还没填」时出现；选了大类或写了卖点就自动收起 */
  const blank = !draft.genreGroup && !draft.pitch.trim() && draft.tags.length === 0

  /** 目标字数：按频道给量级参考，不设门禁 —— 写超长是作者的选择，软件只负责让人知道常见量级 */
  const wan = (n: number) => (Number.isInteger(n / 10000) ? String(n / 10000) : (n / 10000).toFixed(1))
  const targetRangeHint = channelDef?.targetRange
    ? '本频道常见 ' + wan(channelDef.targetRange[0]) + '–' + wan(channelDef.targetRange[1]) + ' 万字'
    : '选频道后给参考区间。'
  const targetOutside =
    channelDef?.targetRange && draft.targetWords > 0
      ? draft.targetWords < channelDef.targetRange[0]
        ? '比本频道常见区间低（' + wan(channelDef.targetRange[0]) + ' 万起），确认是有意写短篇量级。'
        : draft.targetWords > channelDef.targetRange[1]
          ? '比本频道常见区间高（到 ' + wan(channelDef.targetRange[1]) + ' 万），确认是有意写长。'
          : ''
      : ''

  /** 复制选题卡：失败要出声，不能按钮点下去没反应 */
  const copyTopicCard = async () => {
    const text = topicCardText({
      ...draft,
      passed,
      total: checks.length,
      // 证据齐没齐跟着选题卡一起发出去：编辑看的是「做没做过功课」，不是「填了几个空」
      evidence: { done: marketGate.done, total: marketGate.total },
    })
    const ok = await copyText(text)
    if (!ok) {
      toast('复制没成功：浏览器不允许写剪贴板，可以手动选中文本复制', 'error')
      return
    }
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2000)
    toast('已复制选题卡，可以直接发给编辑', 'ok')
  }

  /** 篇幅倒推：统一走 ops.capacity，存稿、休息日、已写字数才算得进去 */
  const chapters =
    draft.targetWords > 0 && draft.chapterWords > 0
      ? Math.ceil(draft.targetWords / Math.max(1, draft.chapterWords))
      : 0
  const cap = capacity({
    targetWords: draft.targetWords,
    dailyWords: draft.dailyWords,
    written: draft.stockWords,
    stockWords: draft.stockWords,
    restDays: draft.restDays ?? 0,
    bufferDays: 7,
  })
  const stockCovers = draft.targetWords > 0 && draft.stockWords >= draft.targetWords
  const finishMonth = cap && draft.targetWords > 0 && !stockCovers ? cap.finishDate.slice(0, 7) : ''
  const writeDays = cap?.workDays ?? 0
  const stockDays = cap?.stockDays ?? 0
  const chaptersTooMany = chapters > 1200
  /** 右栏提醒不再写死：按当前缺哪几项给下一步，全过了就指向方向 */
  const openChecks = checks.filter((x) => !x.ok)
  const openLabels = openChecks
    .slice(0, 2)
    .map((x) => x.label.replace(/（[^）]*）/g, ''))
    .join('、')

  /** 体检项 → 输入框：点一下没过的项，直接滚过去并聚焦 */
  const FIELD_OF_CHECK: Record<string, string> = {
    genre: 'field-genre',
    sub: 'field-sub',
    tags: 'field-tags',
    channel: 'field-channel',
    pitch: 'field-pitch',
    target: 'field-target',
    channelMax: 'field-chapter',
  }
  const focusCheck = (key: string) => {
    const fieldId =
      key === 'length'
        ? draft.targetWords <= 0
          ? 'field-target'
          : draft.chapterWords <= 0
            ? 'field-chapter'
            : 'field-daily'
        : FIELD_OF_CHECK[key]
    if (!fieldId) return
    const box = document.getElementById(fieldId)
    if (!box) return
    const wrap = box.closest('details')
    if (wrap && !wrap.open) wrap.open = true
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    box.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' })
    window.setTimeout(() => {
      box.querySelector<HTMLElement>('input:not([type="hidden"]), select, textarea, button')?.focus({ preventScroll: true })
    }, reduce ? 0 : 260)
  }

  /** 四条证据点一下就去补：卖点回表单，对标去市场调研，扫榜与避雷在本页 */
  const jumpEvidence = (key: 'scans' | 'benchmarks' | 'selling' | 'risks') => {
    if (key === 'selling') return focusCheck('pitch')
    if (key === 'benchmarks') return navigate('/verify')
    const el = document.getElementById(key === 'scans' ? 'scan' : 'risk')
    if (!el) return
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' })
    window.setTimeout(() => el.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true }), reduce ? 0 : 260)
  }

  /** 只在「填了但不合格」时红，不把空表单一进来就染红 */
  const failed = (key: string) => checks.find((c) => c.key === key && !c.ok && !c.empty)
  const subError = draft.genreGroup && subs.length === 0 ? '至少选 1 个子类' : undefined
  const tagsError =
    draft.tags.length > 0 && draft.tags.length < 3 ? `还差 ${3 - draft.tags.length} 个标签` : undefined
  const pitchError = pitchLen > 0 && pitchLen < PITCH_MIN ? `还差 ${PITCH_MIN - pitchLen} 字；写到 20 字才算一句能用的卖点` : undefined
  const targetError = failed('target') ? '至少 1 万字；先填个大概，后面还能改' : undefined
  const chapterError =
    failed('channelMax') && channelDef?.chapterWordsMax
      ? `本频道单章不超过 ${channelDef.chapterWordsMax} 字`
      : failed('length') && draft.targetWords > 0 && draft.chapterWords <= 0
        ? '填一个单章字数；先填 2000 也行'
        : undefined
  const dailyError = failed('length') && draft.chapterWords > 0 ? '日更不能为 0；哪怕先写 3000' : undefined
  const nextTip = !draft.genreGroup
    ? '先把大类定下来。大类决定读者池，子类才有意义。'
    : subs.length === 0
      ? '大类只是池子，落到 1–2 个具体子类，才算选题成立。'
      : openChecks.length > 0
        ? `还剩 ${openChecks.length} 项没成立：${openLabels}${openChecks.length > 2 ? ' 等' : ''}。先把最短的那块补上。`
        : '体检都过了。想看同类热度榜作参考可打开「市场调研（可选）」；不急，就直接去②把方向定下来。'

  // 日更写不满一章，等于永远断在半章上，节奏会散 —— 这是真实约束，不是评分
  const shortChapter =
    draft.chapterWords > 0 && draft.dailyWords > 0 && draft.dailyWords < draft.chapterWords

  /** 卖点字数：只提示长度，不评价写得好不好；阈值与体检共用 */
  const pitchHint =
    pitchLen === 0
      ? ''
      : pitchLen < PITCH_MIN
        ? `还差 ${PITCH_MIN - pitchLen} 字`
        : pitchLen < PITCH_GOOD
          ? `达标 —— 最低线过了；写到 ${PITCH_GOOD} 字更容易反推冲突`
          : pitchLen > PITCH_MAX
            ? '偏长 —— 一句话念不完，砍掉形容词'
            : '长度合适'

  /** Hero 不能空着：没写一句话题材，就先摘卖点第一句顶上 */
  /** 四要素骨架只该插一次：再点一次会叠成两份「谁：」，反而要手工删 */
  const hasSkeleton = ['谁：', '困境：', '手段：', '回报：'].every((k) => draft.pitch.includes(k))
  const heroLine = draft.topicLine?.trim() ?? ''
  const pitchFirstLine =
    draft.pitch
      .trim()
      .split(/[。；\n]/)
      .map((s) => s.trim())
      .filter(Boolean)[0]
      ?.slice(0, 60) ?? ''

  const changeGenre = (nextGenre: string) => {
    const oldGenre = draft.genreGroup
    if (oldGenre) subCache.current[oldGenre] = subs
    // 选回「请选择」是主动清空，不该弹「原子类不属于空字符串」这种像报错的话
    if (!nextGenre) {
      if (oldGenre || subs.length) changeWithUndo('已清空大类与子类', () => patch({ genreGroup: '', subGenres: [] }))
      else patch({ genreGroup: '', subGenres: [] })
      return
    }
    const valid = SUB_GENRES[nextGenre] ?? []
    const restored = (subCache.current[nextGenre] ?? []).filter((s) => valid.includes(s)).slice(0, 2)
    const dropped = subs.some((s) => !valid.includes(s))
    // 换了题材，原频道可能整类作废（男频付费 / 女频付费）：不适用就当场清空，
    // 不留一个「下拉框里看不见、库里还存着」的值 —— 那种隐藏比报错更难查。
    const nextChannels = channelsFor(profileOf({ genreGroup: nextGenre, subGenres: restored })).map((c) => c.value)
    const nextChannel = draft.channel && !nextChannels.includes(draft.channel) ? '' : draft.channel
    if (nextChannel !== draft.channel) {
      toast('「' + draft.channel + '」不属于「' + nextGenre + '」的频道，已清空，请在频道里重选', 'info')
    }
    const apply = () => patch({ genreGroup: nextGenre, subGenres: restored, channel: nextChannel })
    // 只有「真的会动到子类」时才给撤销：单纯换大类不打断人
    if (dropped) {
      changeWithUndo(
        '已换大类到「' + nextGenre + '」，子类重置为' + (restored.length ? restored.join('、') : '空'),
        apply,
      )
    } else apply()
  }

  const toggleSub = (s: string) => {
    if (subs.includes(s)) patch({ subGenres: subs.filter((x) => x !== s) })
    else if (subs.length < 2) patch({ subGenres: [...subs, s] })
  }

  return (
    <div className="space-y-4">
      <PageHeader
        step="①"
        title="选题"
        desc="题材、卖点、篇幅，三件事一次定完。"
      />

      {readOnly && (
        <div className="rounded-xl border border-warn-line-strong bg-warn-bg px-4 py-2.5 text-small leading-relaxed text-warn-ink" role="status">
          当前身份是「只读」：本页改动不会保存。要给意见请用批注，要改稿请让这本书的所有者调整权限。
        </div>
      )}

      {/* 保存状态单独一行：放在卡片外，才有固定位置、不会被徽标挤走，也不会在按钮里套按钮 */}
      <div className="flex min-h-5 items-center justify-end gap-2 text-small" aria-live="polite">
        {conflict && <span className="text-warn-ink-soft">已暂停自动保存</span>}
        {saveState === 'saving' && <span className="text-ink-soft/85">保存中…</span>}
        {/* 成功态不在这儿重复：顶栏已经有「本机 / 待推 / 已上云」。这里只负责「还没落地」和「落地失败」 */}
        {saveState === 'error' && (
          <>
            <span className="text-danger-ink">保存失败，改动还在本机</span>
            <button
              type="button"
              onClick={() => void flush()}
              className="min-h-7 rounded-md border border-danger-line-strong bg-danger-bg px-2 py-0.5 text-small font-medium text-danger-ink hover:bg-danger-bg-strong"
            >
              重试
            </button>
          </>
        )}
      </div>

      {conflict &&
        createPortal(
          <div
            role="alert"
            data-testid="setup-conflict"
            className="fixed left-1/2 top-[4.5rem] z-40 max-h-[70vh] w-full max-w-[680px] -translate-x-1/2 overflow-auto rounded-xl border border-warn-line-strong bg-warn-bg px-4 py-3 text-small leading-relaxed text-warn-ink-strong shadow-[var(--elev-3)]"
          >
          <div className="text-body font-medium">另一个窗口刚改过这本书，自动保存已暂停</div>
          <div className="mt-1">
            对方改了：<b>{fieldNames(conflict.fields)}</b>。其中「{fieldNames(conflict.overlap)}」你这边也在改，两边保存会互相覆盖。
          </div>
          <div className="mt-1 text-warn-ink/75">
            「用我这版」写进你这边；「改用对方的」丢掉你未保存的改动。
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={keepMine}
              className="min-h-7 rounded-md border border-warn-line-strong bg-surface px-2.5 py-1 text-small font-medium text-warn-ink-strong transition-colors hover:bg-warn-bg-strong "
            >
              用我这版
            </button>
            <button
              type="button"
              onClick={takeLatest}
              className="min-h-7 rounded-md px-2 py-1 text-small text-warn-ink transition-colors hover:bg-warn-bg-strong "
            >
              改用对方的
            </button>
          </div>
          </div>,
          document.body,
        )}

      {/* 选题卡：四段表单填完，得有个地方能一眼看到「这本书现在是什么样」 */}
      <section data-testid="setup-hero" className="relative overflow-hidden rounded-2xl border border-line/70 bg-surface">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_0%_-60%,var(--paper-glow)_0%,transparent_65%)]"
        />
        <div className="relative flex flex-row items-center justify-between gap-6 p-5">
          <button
            type="button"
            className="min-h-7 min-w-0 cursor-pointer text-left"
            title={heroLine ? '点了跳到下面填这一句的地方' : '还没写一句话题材，点了去卖点区'}
            onClick={() =>
              document
                .getElementById(heroLine ? 'sec-genre' : 'sec-pitch')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
            }
          >
            <div className="break-words text-body font-semibold leading-snug text-ink">
              {heroLine ? (
                heroLine
              ) : (
                <span className="text-h3 font-normal text-ink-soft/85">
                  {pitchFirstLine ? (
                    <>
                      <span className="text-ink-soft/60">卖点摘句 · </span>
                      {pitchFirstLine}
                    </>
                  ) : (
                    '还没写一句话题材'
                  )}
                </span>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {draft.genreGroup ? <Badge tone="brand">{draft.genreGroup}</Badge> : <Badge tone="muted">未选大类</Badge>}
              {subs.map((s) => (
                <Badge key={s}>{s}</Badge>
              ))}
              {draft.channel && <Badge tone="muted">{draft.channel}</Badge>}
              {draft.tags.map((t) => (
                <Chip key={t}>#{t}</Chip>
              ))}

            </div>
          </button>

          {!blank && (
          <div className="flex shrink-0 items-center gap-6">
            <div className="flex items-center divide-x divide-line/70 rounded-lg bg-paper/70 px-1 py-2 text-center">
              <div className="px-3 first:pl-0">
                <div className="font-serif text-stat leading-none tabular-nums text-ink">
                  {draft.targetWords ? (draft.targetWords / 10000).toFixed(0) : '—'}
                </div>
                <div className="mt-1 text-micro text-ink-soft/85">万字</div>
              </div>
              <div className="px-3">
                <div className="font-serif text-stat leading-none tabular-nums text-ink">{chapters ? chapters : '—'}</div>
                <div className="mt-1 text-micro text-ink-soft/85">章</div>
              </div>
              <div className="px-3">
                <div className="whitespace-nowrap font-serif text-stat leading-none tabular-nums text-ink">
                  {stockCovers ? '已够' : finishMonth || '—'}
                </div>
                <div className="mt-1 text-micro text-ink-soft/85">写完</div>
              </div>
            </div>

            <ProgressRing pct={(passed / checks.length) * 100} size={62} stroke={6}>
              <span className="font-serif text-body leading-none text-ink">
                {passed}
                <span className="text-small text-ink-soft">/{checks.length}</span>
              </span>
            </ProgressRing>
          </div>
          )}
        </div>


      </section>

      {/* 门面下面两个高频动作：复制给编辑看、看别人怎么写。都不占常驻空间 */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <button
          type="button"
          onClick={() => void copyTopicCard()}
          className="min-h-7 rounded-md border border-line bg-surface px-3 text-small font-medium text-ink transition-colors hover:border-brand/45 hover:text-brand py-1"
        >
          {copied ? '已复制' : '复制选题卡'}
        </button>
        <button
          type="button"
          onClick={() => setExamplesOpen(true)}
          className="min-h-7 rounded-md px-3 text-small text-ink-soft transition-colors hover:bg-brand/[0.05] hover:text-brand py-1"
        >
          卖点示例
        </button>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_260px] gap-4">


        <div className="space-y-5">
          <div id="sec-genre" className="scroll-mt-24">
          <Section title="题材（三层组合）" desc="大类定读者池，子类定竞争密度，标签定点击率。" actions={genreDone ? <Badge tone="brand">已成形</Badge> : <Badge tone="muted">待补</Badge>}>
            <div className="grid gap-4 grid-cols-2">
              <Field id="field-genre" label="大类（只选 1 个）" required>
                <Select value={draft.genreGroup} onChange={(e) => changeGenre(e.target.value)}>
                  <option value="">请选择</option>
                  {GENRE_GROUPS.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field id="field-channel" label="频道（决定指标与节奏）" required>
                <Select value={draft.channel} onChange={(e) => patch({ channel: e.target.value })}>
                  <option value="">请选择</option>
                  {channelOptions.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.value}
                    </option>
                  ))}
                </Select>

              </Field>
            </div>

            <div id="field-sub" className="mt-4 scroll-mt-28">
              <div className="mb-1.5 flex items-baseline justify-between">
                <span id="sub-label" className="text-small font-medium text-ink-soft">
                  子类（1–2 个）<span className="ml-1 text-small font-normal">选三个以上说明没想清楚</span>
                </span>
                <span className="text-small text-ink-soft/85">{subs.length} / 2</span>
              </div>
              {draft.genreGroup ? (
                <div role="group" aria-labelledby="sub-label" aria-describedby={subError ? 'sub-error' : undefined} aria-invalid={!!subError} className="flex flex-wrap gap-1.5">
                  {(SUB_GENRES[draft.genreGroup] ?? []).map((s) => {
                    const on = subs.includes(s)
                    const disabled = !on && subs.length >= 2
                    return (
                      <button
                        key={s}
                        type="button"
                        disabled={disabled}
                        onClick={() => toggleSub(s)}
                        className={`min-h-7 rounded-lg border px-2.5 py-1.5 text-small transition-[color,background-color,border-color,box-shadow,transform,opacity] ${
                          on
                            ? 'border-brand bg-brand/8 font-medium text-brand'
                            : disabled
                              ? 'cursor-not-allowed border-line/60 text-ink-soft/85'
                              : 'border-line bg-surface text-ink-soft hover:border-ink-soft/60'
                        }`}
                      >
                        {s}
                      </button>
                    )
                  })}
                </div>
              ) : (
                <p className="text-small text-ink-soft/85">先选大类</p>
              )}
              {subError && <p id="sub-error" className="mt-1 text-micro leading-relaxed text-danger-ink">{subError}</p>}
            </div>

            <div className="mt-4">
              <Field id="field-tags" label="标签（3–5 个）" required error={tagsError}>
                <TagInput
                  value={draft.tags}
                  onChange={(tags) => patch({ tags })}
                  suggestions={tagSuggestions}
                  max={5}
                  placeholder="回车添加，如：规则怪谈"
                />
              </Field>
            </div>

            <div className="mt-4">
              <Field
                label="一句话题材描述"
                hint={`不要求是卖点，只要能让别人一秒知道这是什么书。最多 40 字（${(draft.topicLine ?? '').length}/40）。`}
              >
                <Input
                  value={draft.topicLine ?? ''}
                  maxLength={40}
                  placeholder="一个只能看见未来 24 小时报修单的夜班物业……"
                  onChange={(e) => patch({ topicLine: e.target.value })}
                />
              </Field>
            </div>
          </Section>
          </div>

          <div id="sec-pitch" className="scroll-mt-24">
          <Section
            title="核心卖点一句话"
            desc="公式：谁 + 什么困境 + 什么独特手段 + 什么情绪回报。这一句要能反推出 20 个具体冲突。"
            actions={pitchDone ? <Badge tone="brand">已成形</Badge> : <Badge tone="muted">待补</Badge>}
          >
            <div id="field-pitch" className={`scroll-mt-28 ${pitchError ? 'is-invalid' : ''}`}>
              <Textarea
                aria-label="一句话卖点"
                rows={3}
                value={draft.pitch}
                maxLength={300}
                aria-invalid={!!pitchError}
                aria-describedby={pitchError ? 'pitch-error' : undefined}
                placeholder="谁：被业主投诉到想辞职的夜班物业；困境：整栋楼变成怪谈；手段：一张只能看见未来 24 小时报修单的值班表；回报：从想跑路到把业主满意度做到 4.9。"
                onChange={(e) => patch({ pitch: e.target.value })}
              />
              {pitchError && (
                <p id="pitch-error" className="mt-1 text-micro leading-relaxed text-danger-ink">
                  {pitchError}
                </p>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-small text-ink-soft/85">
              <span className="tabular-nums">
                {pitchLen} / 300 字
              </span>
              {pitchHint && <span>{pitchHint}</span>}
              <button
                type="button"
                disabled={hasSkeleton}
                title={
                  hasSkeleton
                    ? '四要素已经在稿子里了；要重填先删掉原来那四行'
                    : '把四要素拆成四行照着填；不想用可以删掉'
                }
                onClick={() => {
                  if (hasSkeleton) return
                  changeWithUndo('已插入四要素骨架', () =>
                    patch({
                      pitch: (draft.pitch.trim() ? draft.pitch.trimEnd() + '\n\n' : '') + '谁：\n困境：\n手段：\n回报：',
                    }),
                  )
                }}
                className="min-h-7 rounded-md border border-line bg-paper/60 px-2 py-1 text-small text-ink-soft transition-[color,background-color,border-color] hover:border-brand/45 hover:text-brand disabled:cursor-not-allowed disabled:border-line/60 disabled:text-ink-soft/60 disabled:hover:border-line/60 disabled:hover:text-ink-soft/60 "
              >
                {hasSkeleton ? '骨架已插入' : '插入四要素骨架'}
              </button>
            </div>

            <details className="mt-3 rounded-lg border border-line bg-paper/50 p-3 group">
              <summary className="flex cursor-pointer list-none items-center justify-between text-small font-medium">
                <span>自查：三条验收线（可选，自己勾，软件不评分）<span className="ml-1.5 tabular-nums text-ink-soft/85">{pitchOk.length}/{PITCH_LINES.length}</span></span>
                <span className="text-ink-soft/85 transition-transform group-open:rotate-90">▸</span>
              </summary>
              <div className="mt-1.5 space-y-1">
                {PITCH_LINES.map((line) => {
                  const on = pitchOk.includes(line.key)
                  return (
                    <label key={line.key} className="flex cursor-pointer items-start gap-2 text-small leading-relaxed">
                      <Checkbox size="sm" className="mt-0.5" checked={on} onChange={() => togglePitch(line.key)} />
                      <span className={on ? 'text-ink-soft/85 line-through' : 'text-ink'}>{line.label}</span>
                    </label>
                  )
                })}
              </div>
              <p className="mt-2 text-small leading-relaxed text-ink-soft/85">
                这三条只能人来判：勾上是给自己留记号，不参与评分。
              </p>
            </details>
          </Section>
          </div>

          <div id="sec-market" className="scroll-mt-24">
          <Section
            title="市场证据"
            desc="扫榜、对标、卖点、避雷，四件事都有据才算过这一关。"
            actions={
              marketGate.ok ? (
                <Badge tone="brand">证据齐</Badge>
              ) : (
                <Badge tone="muted">差 {marketGate.total - marketGate.done} 项</Badge>
              )
            }
          >
            <TopicEvidence
              onJump={jumpEvidence}
              board={board}
              bench={{
                count: benchCount,
                same: benchSame,
                medianWords: benchStats.medianWords,
                sampleEnough: benchStats.sampleEnough,
              }}
              evidence={marketEvidence}
              readOnly={readOnly}
              onChange={saveBoard}
            />
          </Section>
          </div>
          <div id="sec-length" className="scroll-mt-24">
          <Section title="篇幅与更新（倒推产能）" desc="先把字数与节奏定死，再决定日更能不能撑住。" actions={lengthDone ? <Badge tone="brand">已成形</Badge> : <Badge tone="muted">待补</Badge>}>
            <div className="grid gap-4 grid-cols-2">
              <Field id="field-target" label="目标总字数" error={targetError} hint={targetRangeHint}>
                <WanInput
                  label="目标总字数（万）"
                  value={draft.targetWords}
                  max={MAX_TARGET_WORDS}
                  onCommit={(n) => patch({ targetWords: n })}
                />
                <Presets
                  list={(channelDef?.targetPresets ?? [300000, 600000, 1000000, 2000000]).slice(0, 2)}
                  onPick={(v) => patch({ targetWords: v })}
                />
                {targetOutside && (
                  <p className="mt-1 text-small leading-relaxed text-ink-soft">{targetOutside}</p>
                )}
              </Field>
              <Field id="field-daily" label="日更字数" error={dailyError}>
                <Input
                  type="number"
                  min={0}
                  max={MAX_DAILY_WORDS}
                  inputMode="numeric"
                  value={draft.dailyWords || ''}
                  onChange={(e) => patch({ dailyWords: toInt(e.target.value, MAX_DAILY_WORDS) })}
                />
                <Presets list={[3000, 9000]} suffix=" 字" onPick={(v) => patch({ dailyWords: v })} />
                {channelDef?.dailyHint && (
                  <p className="mt-1 text-small leading-relaxed text-ink-soft/85">{channelDef.dailyHint}</p>
                )}
              </Field>
            </div>

            <details data-testid="length-more" className="mt-3 rounded-lg border border-line bg-paper/50 px-3 py-2">
              <summary className="flex cursor-pointer list-none items-center gap-2 text-small [&::-webkit-details-marker]:hidden">
                <span className="font-medium text-ink">更多产能参数</span>
                <span className="text-ink-soft/85">单章字数 · 现有存稿</span>
                <span className="ml-auto tabular-nums text-ink-soft/85">
                  {draft.chapterWords ? `${draft.chapterWords} 字/章` : '单章未定'}
                  {draft.stockWords > 0 ? ` · 存稿 ${Math.round(draft.stockWords / 100) / 100} 万` : ''}
                </span>
              </summary>
              <div className="mt-3 grid gap-4 grid-cols-2">
              <Field
                id="field-chapter"
                label="单章字数"
                error={chapterError}
                hint={channelDef ? `本频道常见 ${channelDef.chapterHint}` : '选频道后给参考区间。'}
              >
                <Input
                  type="number"
                  min={0}
                  max={MAX_CHAPTER_WORDS}
                  inputMode="numeric"
                  value={draft.chapterWords || ''}
                  onChange={(e) => patch({ chapterWords: toInt(e.target.value, MAX_CHAPTER_WORDS) })}
                />
                <Presets list={[2000, 3000]} suffix=" 字" onPick={(v) => patch({ chapterWords: v })} />
              </Field>
              <Field label="现有存稿字数">
                <WanInput
                  label="现有存稿字数（万）"
                  value={draft.stockWords}
                  max={MAX_TARGET_WORDS}
                  onCommit={(n) => patch({ stockWords: n })}
                />
              </Field>
              </div>
            </details>

            <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-small text-ink-soft">
              <span>
                存稿覆盖 
                <span className="font-serif text-stat leading-none tabular-nums text-ink">
                  {draft.targetWords > 0 && draft.stockWords > 0
                    ? Math.min(100, Math.round((cap?.progress ?? 0) * 100)) + '%'
                    : '—'}
                </span>
              </span>
              <span>
                纯写天数 
                <span className="font-serif text-stat leading-none tabular-nums text-ink">
                  {draft.targetWords && draft.dailyWords ? `${writeDays} 天` : '—'}
                </span>
              </span>
              <span>
                存稿能顶 
                <span className="font-serif text-stat leading-none tabular-nums text-ink">
                  {draft.dailyWords ? `${stockDays} 天` : '—'}
                </span>
              </span>
            </p>



            {shortChapter && (
              <div className="mt-3 rounded-lg border border-warn-line bg-warn-bg/60 px-3 py-2 text-small leading-relaxed text-warn-ink">
                日更 {draft.dailyWords} 字写不满单章 {draft.chapterWords} 字 —— 每天都在半章上断，节奏会散。要么把单章压到{' '}
                {Math.max(500, Math.floor(draft.dailyWords / 500) * 500)} 字，要么把日更提到{' '}
                {Math.ceil(draft.chapterWords / 100) * 100} 字。
              </div>
            )}

            {chaptersTooMany && (
              <div className="mt-3 rounded-lg border border-warn-line bg-warn-bg/60 px-3 py-2 text-small leading-relaxed text-warn-ink">
                按这个字数与单章，要写 {chapters.toLocaleString()} 章 —— 单本很少有人在平台上追到一千章以上。
                要么压目标字数，要么把单章加长。
              </div>
            )}
          </Section>
          </div>
        </div>

        <div className="sticky top-[4.5rem] max-h-[calc(100vh-6rem)] space-y-4 self-start overflow-y-auto pb-4">
          <div
            className={`rounded-xl border p-4 transition-[color,background-color,border-color,box-shadow,transform,opacity] ${
              passed === checks.length ? 'border-brand/45 bg-brand/[0.04]' : 'border-line bg-surface'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-small font-semibold">选题体检</span>
              <span className="flex items-center gap-1.5">
                {passed === checks.length && <Badge tone="brand">已通过</Badge>}
                <span className={`text-small tabular-nums ${passed === checks.length ? 'text-brand' : 'text-ink-soft/85'}`}>
                  {passed}/{checks.length}
                </span>
              </span>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <div className="h-1 flex-1 overflow-hidden rounded-full bg-line">
                <div
                  className="h-full min-w-[2px] rounded-full bg-brand transition-[width] duration-500"
                  style={{ width: `${(passed / checks.length) * 100}%` }}
                />
              </div>
              <span className="text-micro tabular-nums text-ink-soft/85">
                {Math.round((passed / checks.length) * 100)}%
              </span>
            </div>
            <div className="mt-3 space-y-2">
              {checks.map((c) => (
                <Check
                  key={c.key}
                  state={c.ok ? 'ok' : c.empty ? 'empty' : 'bad'}
                  onClick={c.ok ? undefined : () => focusCheck(c.key)}
                >
                  {c.label}
                </Check>
              ))}
              {openChecks.length > 0 && (
                <p className="text-micro leading-relaxed text-ink-soft/85">点一下没过的项，直接跳到对应输入框。</p>
              )}
            </div>
            <div className="mt-3 border-t border-line pt-3">
              <p className={`text-small leading-relaxed ${passed === checks.length ? 'text-ink-soft/85' : 'text-warn-ink'}`}>
                {passed === checks.length
                  ? `${checks.length} 项都过了。门槛而已，念一遍卖点再走。`
                  : nextTip}
              </p>
            </div>
          </div>


          {channelDef && (
            <div className="rounded-xl border border-line bg-surface p-4">
              <div className="flex items-center gap-2">
                <span className="text-small font-semibold">频道硬约束</span>
                <Badge tone="brand">{channelDef.value}</Badge>
              </div>
              <div className="mt-2 space-y-1.5 text-small leading-relaxed">
                <div className="text-ink-soft">
                  核心指标：<span className="text-ink">{channelDef.metrics}</span>
                </div>
                <div className="text-ink-soft">
                  硬约束：<span className="text-ink">{channelDef.constraint}</span>
                </div>
              </div>
              <ChannelGlossary def={channelDef} />
            </div>
          )}


        </div>
      </div>

      {examplesOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4"
            onClick={() => setExamplesOpen(false)}
          >
            <div
              ref={sheetRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="pitch-examples-title"
              data-testid="pitch-examples"
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[85vh] w-full max-w-[660px] flex-col rounded-2xl border border-line bg-surface p-4 shadow-[var(--elev-3)]"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div id="pitch-examples-title" className="text-sm font-semibold text-ink">
                    卖点长什么样
                  </div>
                  <p className="mt-1 text-small leading-relaxed text-ink-soft">
                    不是模板，是结构：谁 + 什么困境 + 什么独特手段 + 什么情绪回报。挑一条拆开看，别整句照抄。
                    {draft.genreGroup ? `（同「${draft.genreGroup}」的排前面）` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setExamplesOpen(false)}
                  aria-label="关闭示例"
                  className="-mr-1 -mt-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-ink-soft transition-colors hover:bg-paper-deep hover:text-ink"
                >
                  ×
                </button>
              </div>
              <div className="mt-3 min-h-0 flex-1 space-y-2 overflow-auto pr-1">
                {examplesFor(draft.genreGroup).map((x) => (
                  <div key={x.line} className="rounded-lg border border-line bg-paper/50 p-3">
                    <div className="flex items-baseline gap-2">
                      <Badge tone={x.genre === draft.genreGroup ? 'brand' : 'muted'}>{x.genre || '通用'}</Badge>
                      <span className="text-small text-ink-soft/85">结构示例</span>
                    </div>
                    <p className="mt-1.5 text-small leading-relaxed text-ink">{x.line}</p>
                    <p className="mt-1 text-small leading-relaxed text-ink-soft/85">它为什么成立：{x.note}</p>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-3">
                <span className="text-small text-ink-soft/85">看完回来写自己的那一句，不用像示例那么长。</span>
                <button
                  type="button"
                  onClick={() => setExamplesOpen(false)}
                  className="min-h-7 shrink-0 rounded-md border border-line bg-surface px-3 py-1 text-small font-medium text-ink transition-colors hover:border-brand/45 hover:text-brand "
                >
                  知道了
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
      <NextStepBar
        step="① 选题"
        items={checks.map(({ label, ok }) => ({ label, ok }))}
        to="/direction"
        nextLabel="② 方向"
        note="下一步：② 方向，把视角、爽点和主线定下来。"
      />
    </div>
  )
}

export function SetupPage() {
  return (
    <RequireProject>
      <SetupInner />
    </RequireProject>
  )
}


