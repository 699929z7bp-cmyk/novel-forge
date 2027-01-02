import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import type { Project } from '../db/types'
import { CHANNELS, GENRE_GROUPS, PLATFORMS, SUB_GENRES, VERDICTS, type ChannelDef } from '../lib/options'
import { channelsFor, profileOf, tagsFor } from '../lib/genreProfile'
import { capacity } from '../lib/ops'
import { wordsOf } from '../lib/stats'
import { benchmarkStats } from '../lib/verify'
import { PITCH_GOOD, PITCH_MAX, PITCH_MIN, topicStatus } from '../lib/topic'
import { registerFlusher } from '../lib/flush'
import { changedProjectFields, conflictedProjectFields } from '../lib/projectConflict'
import { toast } from '../lib/toast'
import { isReadOnly } from '../lib/permission'
import { useRole } from '../lib/useRole'
import { copyText, topicCardText } from '../lib/topicCard'
import { useEscClose } from '../lib/useEscClose'
import { useFocusTrap } from '../lib/useFocusTrap'
import { saveTopicBoard } from '../lib/topicBoardSave'
import { examplesFor } from '../lib/pitchExamples'
import { useApp } from '../store/app'
import { RequireProject } from '../components/RequireProject'
import { TagInput } from '../components/TagInput'
import { TopicEvidence } from '../components/TopicEvidence'
import { emptyBoard, normalizeBoard, topicGate, topicOverall, type TopicBoard } from '../lib/topicBoard'
import { NextStepBar } from '../components/NextStepBar'
import { PageSkeleton, Badge, Checkbox, Chip, Field, Input, PageHeader, ProgressRing, Section, Select, Textarea } from '../components/ui'

type CheckState = 'ok' | 'bad' | 'empty'

/**
 * 冲突横幅上的「对方改动时间」：只说到能判断新旧的粒度。
 * 精确到秒的时间戳在「两个窗口同时开着」这个场景里没有用，
 * 作者要判断的只有一件事——这是刚才那一下，还是上午那版。
 */
function timeAgo(at: number): string {
  if (!at) return ''
  const diff = Date.now() - at
  if (diff < 60_000) return '刚刚'
  if (diff < 3_600_000) return Math.max(1, Math.floor(diff / 60_000)) + ' 分钟前'
  if (diff < 86_400_000) return Math.floor(diff / 3_600_000) + ' 小时前'
  const d = new Date(at)
  return d.getMonth() + 1 + ' 月 ' + d.getDate() + ' 日'
}

const SETUP_FIELD_CN: Partial<Record<keyof Project, string>> = {
  title: '书名',
  genreGroup: '题材池',
  subGenres: '具体题材',
  tags: '标签',
  topicLine: '一句话题材描述',
  pitch: '核心卖点',
  pitchChecks: '卖点验收线',
  channel: '频道',
  platform: '目标平台',
  targetWords: '目标总字数',
  chapterWords: '单章字数',
  dailyWords: '日更字数',
  stockWords: '现有存稿字数',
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

/**
 * 字数这类数字没人愿意一个个敲：给几档常见的，点一下就行。
 *
 * current 一定要传：以前胶囊只负责「填值」，不负责「显示我选了哪档」，
 * 点过 100 万之后三个胶囊长得一模一样，用户看不出自己点没点上，
 * 也看不出输入框里那个数是不是来自某一档。命中档排第一 + aria-pressed 收口。
 */
function Presets({
  list,
  onPick,
  suffix,
  current,
}: {
  list: number[]
  onPick: (v: number) => void
  suffix?: string
  /** 输入框当前值（字数）；命中某一档时该档排第一并高亮 */
  current?: number
}) {
  const ordered = current && list.includes(current) ? [current, ...list.filter((v) => v !== current)] : list
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5">
      {ordered.map((v) => {
        const on = current === v
        return (
          <button
            key={v}
            type="button"
            data-testid="preset-pill"
            aria-pressed={on}
            onClick={() => onPick(v)}
            className={`min-h-7 rounded-md border px-2 py-0.5 text-small tabular-nums transition-[color,background-color,border-color] ${
              on
                ? 'border-brand/60 bg-brand/8 font-medium text-brand'
                : 'border-line bg-paper/60 text-ink-soft hover:border-brand/45 hover:text-brand'
            }`}
          >
            {v >= 10000 ? `${v / 10000} 万` : v}
            {suffix}
          </button>
        )
      })}
    </div>
  )
}

/**
 * 大数字按「万」填：库里仍存字数（2000000），输入框只认 200。
 * 本地文本状态是为了让「12.」这种中间态不被立刻改写成「12」。
 *
 * aria-* 必须自己声明并转给内部 input：`Field` 用 cloneElement 把
 * aria-labelledby / aria-invalid / aria-describedby 挂在**第一个子元素**上，
 * 也就是挂在 WanInput 这个组件上。组件不透传，读屏就永远听不到这个框叫什么、
 * 错在哪（以前只对普通 Input 有效，字数框是个例外，错误态嘴上说、耳朵里没有）。
 */
function WanInput({
  value,
  max,
  label,
  onCommit,
  'aria-labelledby': ariaLabelledBy,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
}: {
  value: number
  max: number
  label: string
  onCommit: (n: number) => void
  'aria-labelledby'?: string
  'aria-invalid'?: boolean
  'aria-describedby'?: string
}) {
  const fmt = (n: number) => (n > 0 ? String(Math.round((n / 10000) * 100) / 100) : '')
  const [text, setText] = useState(fmt(value))
  /** 超上限的提示 1.2 秒只弹一次：否则按住数字键就是连珠炮 toast */
  const capped = useRef(false)
  const maxWan = Math.round((max / 10000) * 100) / 100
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
        aria-label={label}
        aria-labelledby={ariaLabelledBy}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        value={text}
        onChange={(e) => {
          const raw = e.target.value
          setText(raw)
          const n = Number(raw)
          const words = Number.isFinite(n) && n > 0 ? Math.round(n * 10000) : 0
          // 超上限不能静默截断：以前填 3000 万，输入框还写着 3000、库里存的却是 2000 万
          if (words > max && !capped.current) {
            capped.current = true
            toast(`最多 ${maxWan} 万，已按上限算`, 'info')
            window.setTimeout(() => {
              capped.current = false
            }, 1200)
          }
          onCommit(Math.min(max, words))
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
 * 撤销能碰的字段：只有本页表单上这几个。
 * verdict（做不做）、startDate / restDays（运营口径）、pitchChecks（自查勾选）都不在里面——
 * 它们归别的页面管，撤销一次「换题材池」不该顺手把它们也退回旧值。
 */
const UNDO_FIELDS = [
  'genreGroup',
  'subGenres',
  'tags',
  'channel',
  'platform',
  'topicLine',
  'pitch',
  'targetWords',
  'chapterWords',
  'dailyWords',
  'stockWords',
] as const

type UndoSnapshot = Partial<Pick<Project, (typeof UNDO_FIELDS)[number]>>

function undoSnapshot(p: Project): UndoSnapshot {
  const out: Record<string, unknown> = {}
  for (const k of UNDO_FIELDS) out[k] = p[k]
  return out as UndoSnapshot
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
    platform: typeof p.platform === 'string' ? p.platform : '',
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
  /** 已经写了多少：和总览、项目库同一个口径（正文去空白字数），不是存稿 */
  const chapterRows = useLiveQuery(() => db.chapters.where('projectId').equals(id).toArray(), [id])
  const writtenWords = wordsOf(chapterRows ?? [])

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
  /** 空卡：卖点还空着，复制出去只有书名一行，发给编辑没有意义 */
  const cardEmpty = !(draft?.pitch ?? '').trim()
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
    // 题材池/具体题材算一组：只改其中一个也算撞车，否则会拼出「幻想类 + 现代都市」这种非法组合。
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
  const undoRef = useRef<{ snapshot: UndoSnapshot; label: string } | null>(null)
  const restoreRef = useRef<() => void>(() => {})
  const sheetRef = useRef<HTMLDivElement>(null)
  /**
   * 窄窗里右栏那条横条展开没展开（第四批 L1）。
   * 只在主栏 ≤860 时起作用：宽窗里体检 + 频道 + 篇幅三张卡一直摊着，这个状态不参与渲染。
   * 默认收起——不收就等于把 960 下 2,600px 的高度原样留着，横条白做。
   */
  const [asideOpen, setAsideOpen] = useState(false)
  // 示例抽屉的两条键盘边界：Esc 关掉并把焦点还给触发按钮；Tab 首尾相接，不跑回背后页面
  useEscClose(examplesOpen, () => setExamplesOpen(false))
  useFocusTrap(examplesOpen, sheetRef)
  restoreRef.current = () => {
    const u = undoRef.current
    if (!u) return
    undoRef.current = null
    patch(u.snapshot)
    toast('已撤销：' + u.label, 'ok')
  }

  /**
   * 先记账再动：变更后 6 秒内，toast 上有「撤销」，非输入框里 Ctrl+Z 也能撤。
   * 记的是**白名单**，不是整份表单：以前快照整页再 patch 回去，
   * 等于把 verdict / restDays / startDate 这些「别的页在管」的字段也一起写回，
   * 撤销一次换题材，就把模式页刚拍的板与运营页刚改的休息日悄悄退了回去。
   */
  const changeWithUndo = (label: string, run: () => void) => {
    const snapshot = undoSnapshot(draft!)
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

  const subs = draft.subGenres  // 标签候选跟着题材走：都市日常不推「宗门 / 灵气复苏」。
  // 频道不跟题材走：11 个频道永远全在，玄幻可以投女频，言情也可以投男频（见 genreProfile.ts）。
  const profile = profileOf({ genreGroup: draft.genreGroup, subGenres: draft.subGenres, channel: draft.channel })
  const channelOptions = channelsFor(profile)
  const tagSuggestions = tagsFor(profile)
  /** 已经能定题材了才推标签：题材池还空着时铺一排候选，等于让人先选标签再想题材 */
  const tagPool = draft.genreGroup ? tagSuggestions : []
  const channelDef = CHANNELS.find((c) => c.value === draft.channel)
  const pitchLen = draft.pitch.trim().length
  /** 三条验收线跟着项目行：换设备、换窗口都在；不再写 localStorage */
  const pitchOk = draft.pitchChecks ?? []
  const togglePitch = (key: PitchKey) => {
    const next = pitchOk.includes(key) ? pitchOk.filter((x) => x !== key) : [...pitchOk, key]
    patch({ pitchChecks: next })
  }

  /**
   * ① 的完成口径只有两个来源，都在 lib 里，本页不再自己算：
   * - 表单层（lib/topic）：题材 / 子类 / 标签 / 频道 / 卖点 / 篇幅 = 7 项，**分母恒为 7**
   *   （单章上限并在「篇幅」那一项里判，不单算一项——否则切个频道分母就 11→12，
   *   看起来像进度被倒扣）
   * - 证据层（lib/topicBoard）：扫榜 / 对标 / 卖点 / 避雷 = 4 项
   * 合成数由 topicOverall 给出（7 + 4 = 11）：环、收口条、项目库主按钮、总览九阶段都取它，
   * 不再出现「页面 7/7 全绿、总览说没做完」这种同一本书两个结论的情况。
   */
  const topic = topicStatus(draft)
  const checks = topic.checks
  const passed = topic.passed
  /** 市场证据层：与表单体检分开算，互不冒充 */
  const board = normalizeBoard(boardRow ?? emptyBoard(id), id)
  const marketEvidence = { benchmarkCount: benchCount, pitchLen }
  /** 对标的实话：只显示，不进 topicGate —— 本数门槛仍是「≥ 2 本」，阈值不动 */
  const benchStats = benchmarkStats(benchRows)
  const benchSame = benchRows.filter((b) => (b.tags ?? []).some((t) => draft.tags.includes(t))).length
  const marketGate = topicGate(board, marketEvidence)
  /**
   * ① 做完了没有：表单 + 证据一个总数（7 + 4 = 11）。
   * 页面上的环、收口条、右栏底部那句话、项目库主按钮、总览九阶段，全部取这一个数；
   * 表单与证据各自的原数仍在 overall.form / overall.gate 里，需要细说时再用。
   */
  const overall = topicOverall(draft, board, marketEvidence)
  const formReady = topic.level === 'ready'
  /* 证据的短名字：条目名是「对标书 ≥ 2 本」这种带门槛的整句，卡片上只要「对标」两个字 */
  const EVIDENCE_CN: Record<string, string> = { scans: '扫榜', benchmarks: '对标', selling: '卖点', risks: '避雷' }
  const openEvidence = marketGate.items
    .filter((i) => !i.ok)
    .map((i) => EVIDENCE_CN[i.key] ?? i.name.replace(/\s*≥.*$/, ''))
  const evidenceLeft = marketGate.total - marketGate.done
  /**
   * 拍板（第五批 L6）：写项目行上早就有的 verdict / verdictNote ——
   * 项目库、方向页的决策区、导出的选题清单读的都是这一份，这里只是补上「看完证据在哪儿落笔」。
   * 再点一次同一个按钮就是取消：拍板能改主意，但理由跟着一起清，
   * 免得「已撤销的决定」还挂着一条旧理由误导下一眼。
   */
  const pickVerdict = (v: 'doing' | 'pivot' | 'not') => {
    if (draft.verdict === v) {
      patch({ verdict: '', verdictNote: '' })
      toast('已取消拍板')
      return
    }
    patch({ verdict: v })
    toast(v === 'doing' ? '记下了：做' : v === 'pivot' ? '记下了：换角度' : '记下了：不做', 'ok')
  }
  /** 库里可能存着旧口径的 verdict（导入的 'go' / 'drop'），只有这三档才算「已经拍过板」 */
  const voted =
    draft.verdict === 'doing' || draft.verdict === 'pivot' || draft.verdict === 'not'
  /** 拍板下面那句话：说清「接下来谁会来核你」，不做空鼓励 */
  const verdictHint =
    draft.verdict === 'not'
      ? (draft.verdictNote ?? '').trim()
        ? { tone: 'muted' as const, text: '已记下：项目库会显示「决定：不做」，方向页的决策也照这条走。' }
        : { tone: 'warn' as const, text: '不做的理由必填 —— 半年后只有它能替你解释当时为什么放弃。' }
      : draft.verdict === 'doing'
        ? evidenceLeft > 0
          ? {
              tone: 'muted' as const,
              text: `证据还差 ${evidenceLeft} 项；方向页还要留 3 条差异化备选。`,
            }
          : { tone: 'muted' as const, text: '方向页会核：说「做」要 3 条差异化备选。' }
        : draft.verdict === 'pivot'
          ? { tone: 'muted' as const, text: '方向页会核：换角度要 1 条具体的新切入点。' }
          : { tone: 'muted' as const, text: '' }
  /** 写入口统一走这里：只读身份直接吞掉，不靠给每个滑块加 disabled */
  const saveBoard = (next: TopicBoard) => {
    if (readOnly) {
      if (!readonlyWarned.current) {
        readonlyWarned.current = true
        toast('当前身份是只读，市场证据没有保存。', 'error')
      }
      return
    }
    void saveTopicBoard(id, next).catch(() => toast('市场证据没写进本地，请再试一次', 'error'))
  }
  /**
   * 三步引导只在「一个字都还没填」时出现。
   * 但「只填了字数」也是填了：以前这里只看题材/卖点/标签，于是把目标 150 万、日更 6000
   * 都敲完了，Hero 还挂在「还没写一句话题材」上，字数/章数/完本月份一个都不出。
   * 字数、章数、日更任一有值，就该让位给统计块。
   */
  const hasNumbers = draft.targetWords > 0 || draft.chapterWords > 0 || draft.dailyWords > 0
  const blank = !draft.genreGroup && !draft.pitch.trim() && draft.tags.length === 0 && !hasNumbers

  /** 目标字数：按频道给量级参考，不设门禁 —— 写超长是作者的选择，软件只负责让人知道常见量级 */
  const wan = (n: number) =>
    Number.isInteger(n / 10000) ? String(n / 10000) : (n / 10000).toFixed(1).replace(/\.0$/, '')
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

  /**
   * 目标字数预设：三档都跟频道走（男频 60 / 100 / 150 万，女频 20 / 30 / 40 万）。
   * 以前 slice(0, 2) 把第三档砍掉了，于是男频永远点不到 150 万——
   * 而定「长篇」量级的时候，人恰恰要点那一档。
   */
  const targetPresetList = channelDef?.targetPresets ?? [300000, 600000, 1000000]
  /** 单章预设从 chapterHint（「2500–3500 字/章」）里取两个数，别再写死 2000/3000 */
  const chapterPresetList = (() => {
    const nums = ((channelDef?.chapterHint ?? '').match(/\d+/g) ?? []).map(Number).filter((n) => n > 0)
    return nums.length >= 2 ? nums.slice(0, 2) : [2000, 3000]
  })()
  /**
   * 第五批（收尾第 4、5 件）：单章的「常见区间」只由胶囊表达，hint 只在填的值跑到区间外时才说话。
   * 原来两者都在说同一句「本频道常见 2,000–3,000 字/章」，是重复；
   * 而轻小说（常见 1500–2500、上限 3000）填 3000 时，上限判过、区间判不过，界面却一声不响 —— 正是这个空档。
   */
  const chapterRange = (() => {
    const nums = ((channelDef?.chapterHint ?? '').match(/\d+/g) ?? []).map(Number).filter((n) => n > 0)
    return nums.length >= 2 ? ([nums[0], nums[1]] as const) : null
  })()
  const chapterHint =
    !channelDef
      ? '选频道后给参考区间。'
      : chapterRange && draft.chapterWords > 0 && draft.chapterWords > chapterRange[1]
        ? `本频道常见 ${chapterRange[0]}–${chapterRange[1]}；你填 ${draft.chapterWords} 算加长章，一章读不完容易掉章。`
        : chapterRange && draft.chapterWords > 0 && draft.chapterWords < chapterRange[0]
          ? `本频道常见 ${chapterRange[0]}–${chapterRange[1]}；你填 ${draft.chapterWords} 算短章，一个完整钩子可能塞不下。`
          : undefined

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

  /**
   * 章数推算：单章字数没填时按常见的 3000 字估。
   * 以前单章空着就显示「—」，于是「目标 150 万 + 日更 6000」这种已经能算出
   * 500 章、2027-09 写完的组合，Hero 只肯给两个破折号。
   * 填了单章就用填的；估出来的章数不加前缀，它本来就是整数估数。
   */
  const chapterUnit = draft.chapterWords > 0 ? draft.chapterWords : 3000
  const chapters = draft.targetWords > 0 ? Math.ceil(draft.targetWords / Math.max(1, chapterUnit)) : 0
  /**
   * 篇幅倒推：统一走 ops.capacity。
   *
   * written 必须是「真的写了多少」（正文口径，与总览、项目库同一个 wordsOf），
   * 不能拿存稿顶——以前这里传的是 stockWords，于是填了 30 万存稿、一个字没写，
   * 页面就说「已覆盖 27%」；存稿只用来算「断更能顶几天」。
   */
  const cap = capacity({
    targetWords: draft.targetWords,
    dailyWords: draft.dailyWords,
    written: writtenWords,
    stockWords: draft.stockWords,
    restDays: draft.restDays ?? 0,
    bufferDays: 7,
  })
  /** 还差多少字：与 cap.gap 同义，但日更没填时 cap 为 null，这里仍要能显示 */
  const gapWords = Math.max(0, draft.targetWords - writtenWords)
  const stocked = draft.targetWords > 0 && writtenWords + draft.stockWords >= draft.targetWords
  const finishMonth = cap && draft.targetWords > 0 && !stocked ? cap.finishDate.slice(0, 7) : ''
  const writeDays = cap?.workDays ?? 0
  const stockDays = cap?.stockDays ?? 0
  const writtenPct = draft.targetWords > 0 ? Math.min(100, Math.round((writtenWords / draft.targetWords) * 100)) : 0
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
    // 扫榜录入与对标台账都在市场调研页：跳过去，落点由 hash 决定
    if (key === 'scans') return navigate('/verify#scan')
    if (key === 'benchmarks') return navigate('/verify')
    const el = document.getElementById('risk')
    if (!el) return
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' })
    window.setTimeout(() => el.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true }), reduce ? 0 : 260)
  }

  /** 只在「填了但不合格」时红，不把空表单一进来就染红 */
  const failed = (key: string) => checks.find((c) => c.key === key && !c.ok && !c.empty)
  const subError = draft.genreGroup && subs.length === 0 ? '至少选 1 个具体题材' : undefined
  const tagsError =
    draft.tags.length > 0 && draft.tags.length < 3 ? `还差 ${3 - draft.tags.length} 个标签` : undefined
  const pitchError = pitchLen > 0 && pitchLen < PITCH_MIN ? `还差 ${PITCH_MIN - pitchLen} 字；写到 ${PITCH_MIN} 字才算一句能用的卖点` : undefined
  const targetError = failed('target') ? '至少 1 万字；先填个大概，后面还能改' : undefined
  /**
   * 单章超上限的红字自己判，不再找 `channelMax` 这项 check（那一项已经并进 length，分母固定 7）。
   * 判定条件与 topic.ts 的 overChapterMax 必须同源：那边用 chapterWords > chapterMax，
   * 这里再算一遍是同一个不等式，改口径时两处一起改。
   */
  const chapterError =
    channelDef?.chapterWordsMax && draft.chapterWords > channelDef.chapterWordsMax
      ? `本频道单章不超过 ${channelDef.chapterWordsMax} 字；改小一点，或换个频道再写长篇`
      : failed('length') && draft.targetWords > 0 && draft.chapterWords <= 0
        ? '填一个单章字数；先填 2000 也行'
        : undefined
  const dailyError = failed('length') && draft.chapterWords > 0 ? '日更不能为 0；哪怕先写 3000' : undefined
  const nextTip = !draft.genreGroup
    ? '先把题材池定下来。题材池只是分组，具体题材才决定界面怎么收。'
    : subs.length === 0
      ? '题材池只是分组，落到 1–2 个具体题材，才算选题成立。'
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
      if (oldGenre || subs.length) changeWithUndo('已清空题材池与具体题材', () => patch({ genreGroup: '', subGenres: [] }))
      else patch({ genreGroup: '', subGenres: [] })
      return
    }
    const valid = SUB_GENRES[nextGenre] ?? []
    const restored = (subCache.current[nextGenre] ?? []).filter((s) => valid.includes(s)).slice(0, 2)
    const dropped = subs.some((s) => !valid.includes(s))
    // 换题材不动频道：频道是另一条轴（读者池），不是题材的函数。
    // 玄幻投女频、言情投男频都是合法组合，这里任何「清空频道」的判断都是写死。
    const apply = () => patch({ genreGroup: nextGenre, subGenres: restored })
    // 只有「真的会动到具体题材」时才给撤销：单纯换大类不打断人
    if (dropped) {
      changeWithUndo(
        '已换题材池到「' + nextGenre + '」，具体题材重置为' + (restored.length ? restored.join('、') : '空'),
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
      {/* 顺序照抄页面：题材 → 卖点 → 市场证据 → 篇幅。
          以前这句把篇幅写在证据前面，人照着念会先在证据卡上方找一遍篇幅。
          选了「改文案」而不是「挪版面」：挪版会撞第四批 L2（篇幅搬右栏）。 */}
      <PageHeader
        step="①"
        title="选题"
        desc="题材、卖点、市场证据、篇幅，四件事一次定完。"
        /* 保存状态搬进标题行右侧：以前它在卡片前单占一行、还带 min-h-5，
           空着的时候也吃 20px，满页看起来像页头下面凭空多了道缝。
           放这儿位置更对（写作者找「存没存」先看右上角），空态也真的不占位。 */
        actions={
          <div className="flex min-h-7 items-center justify-end gap-2 text-small" aria-live="polite">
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
        }
      />

      {readOnly && (
        <div className="rounded-xl border border-warn-line-strong bg-warn-bg px-4 py-2.5 text-small leading-relaxed text-warn-ink" role="status">
          当前身份是「只读」：本页改动不会保存。要给意见请用批注，要改稿请让这本书的所有者调整权限。
        </div>
      )}

      {conflict &&
        createPortal(
          <div
            role="alert"
            data-testid="setup-conflict"
            className="fixed left-1/2 top-[4.5rem] z-40 max-h-[70vh] w-full max-w-[680px] -translate-x-1/2 overflow-auto rounded-xl border border-warn-line-strong bg-warn-bg px-4 py-3 text-small leading-relaxed text-warn-ink-strong shadow-[var(--elev-3)]"
          >
          <div className="text-body font-medium">另一个窗口刚改过这本书，自动保存已暂停</div>
          <div className="mt-1">
            对方改了：<b>{fieldNames(conflict.fields)}</b>
            {conflict.at ? `（${timeAgo(conflict.at)}）` : ''}。其中「{fieldNames(conflict.overlap)}」你这边也在改，两边保存会互相覆盖。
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
      <section
        data-testid="setup-hero"
        className="setup-hero relative overflow-hidden rounded-2xl border border-line/70 bg-surface"
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_0%_-60%,var(--paper-glow)_0%,transparent_65%)]"
        />
        {/* L5：主栏 ≤700 时这一行竖过来（.setup-hero-row 的容器查询），
            统计块整行落下——960 下标题被右边三数 + 环压成两行窄条，念不成句子 */}
        <div className="setup-hero-row relative flex flex-row items-center justify-between gap-6 p-5">
          <button
            type="button"
            className="min-h-7 min-w-0 cursor-pointer text-left"
            title={heroLine ? '点了跳到下面填这一句的地方' : '一点方向都还没有，点了去填题材与卖点'}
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
                  ) : blank ? (
                    '还没写一句话题材'
                  ) : (
                    '字数定了，题材和卖点还没填'
                  )}
                </span>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {subs.length === 0 && (
                <Badge tone="muted">{draft.genreGroup ? '未选具体题材' : '未选题材'}</Badge>
              )}
              {subs.map((s) => (
                <Badge key={s}>{s}</Badge>
              ))}
              {draft.channel && <Badge tone="muted">{draft.channel}</Badge>}
              {draft.platform && <Badge tone="muted">{draft.platform}</Badge>}
              {draft.tags.map((t) => (
                <Chip key={t}>#{t}</Chip>
              ))}

            </div>
          </button>

          {blank ? (
            <div className="flex shrink-0 flex-wrap items-center gap-1.5" data-testid="setup-guide">
              {[
                { id: 'sec-genre', text: '① 选题材池' },
                { id: 'sec-pitch', text: '② 写一句卖点' },
                { id: 'sec-length', text: '③ 定字数' },
              ].map((s, i) => (
                <span key={s.id} className="flex items-center gap-1.5">
                  {i > 0 && <span className="text-ink-soft/50">›</span>}
                  <button
                    type="button"
                    onClick={() => document.getElementById(s.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                    className="min-h-7 rounded-md border border-line bg-surface px-2.5 text-small text-ink-soft transition-colors hover:border-brand/45 hover:text-brand"
                  >
                    {s.text}
                  </button>
                </span>
              ))}
            </div>
          ) : (
          <div className="setup-hero-stat flex shrink-0 items-center gap-6">
            <div className="flex items-center divide-x divide-line/70 rounded-lg bg-paper/70 px-1 py-2 text-center">
              <div className="px-3 first:pl-0">
                <div className="font-serif text-stat leading-none tabular-nums text-ink">
                  {draft.targetWords ? wan(draft.targetWords) : '—'}
                </div>
                <div className="mt-1 text-micro text-ink-soft/85">万字</div>
              </div>
              <div className="px-3">
                <div className="font-serif text-stat leading-none tabular-nums text-ink">{chapters ? chapters : '—'}</div>
                <div className="mt-1 text-micro text-ink-soft/85">章</div>
              </div>
              <div className="px-3">
                <div className="whitespace-nowrap font-serif text-stat leading-none tabular-nums text-ink">
                  {stocked ? '已够' : finishMonth || '—'}
                </div>
                <div className="mt-1 text-micro text-ink-soft/85">写完</div>
              </div>
            </div>

            <ProgressRing pct={(overall.passed / Math.max(1, overall.total)) * 100} size={62} stroke={6}>
              <span className="font-serif text-body leading-none text-ink">
                {overall.passed}
                <span className="text-small text-ink-soft">/{overall.total}</span>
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
          disabled={cardEmpty}
          title={cardEmpty ? '卖点还没写，复制出去只有书名一行' : undefined}
          className="min-h-7 rounded-md border border-line bg-surface px-3 text-small font-medium text-ink transition-colors hover:border-brand/45 hover:text-brand disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-line disabled:hover:text-ink py-1"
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

      {/* 第三列 260 → 300：篇幅卡也搬进来了（L2），260 宽塞三格数字会把标签折成两行。
          .setup-shell 只做容器查询的锚点，不改布局；变形规则全在 index.css 的 .setup-grid 里。 */}
      <div className="setup-shell">
      <div className="setup-grid grid grid-cols-[minmax(0,1fr)_300px] gap-4">

        <div className="cq space-y-5">
          <div id="sec-genre" className="scroll-mt-24">
          <Section title="题材与频道" desc="题材决定谁来看，频道决定节奏与指标；两者互不限制。">
            <div className="grid gap-4 grid-cols-3 cq-1col">
              <Field id="field-genre" label="题材池（只选 1 个）" required>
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
              <Field id="field-platform" label="目标平台">
                <Select value={draft.platform ?? ''} onChange={(e) => patch({ platform: e.target.value })}>
                  <option value="">投哪里（可后补）</option>
                  {PLATFORMS.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>

            <div id="field-sub" className="mt-4 scroll-mt-28">
              <div className="mb-1.5 flex items-baseline justify-between">
                <span id="sub-label" className="text-small font-medium text-ink-soft">
                  具体题材（最多 2 个）
                </span>
                <span className="text-small tabular-nums text-ink-soft/85">{subs.length} / 2</span>
              </div>
              {draft.genreGroup ? (
                <div role="group" aria-labelledby="sub-label" aria-describedby={subError ? 'sub-error' : undefined} aria-invalid={!!subError} className="flex flex-wrap gap-1.5">
                  {(SUB_GENRES[draft.genreGroup] ?? []).map((s) => {
                    const on = subs.includes(s)
                    const blocked = !on && subs.length >= 2
                    return (
                      <button
                        key={s}
                        type="button"
                        /* 不用 disabled：真按下去要听到一句「为什么加不进去」，
                           一块死掉的按钮只会让人怀疑自己没点准（同 TagInput 的满额提示） */
                        aria-disabled={blocked}
                        aria-pressed={on}
                        title={blocked ? '最多选 2 个：先点掉一个已选的，再选这个' : undefined}
                        onClick={() => {
                          if (blocked) {
                            toast('具体题材最多 2 个：要换，先点掉已选中的一个', 'info')
                            return
                          }
                          toggleSub(s)
                        }}
                        className={`min-h-7 rounded-lg border px-2.5 py-1.5 text-small transition-[color,background-color,border-color,box-shadow,transform,opacity] ${
                          on
                            ? 'border-brand bg-brand/8 font-medium text-brand'
                            : blocked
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
                <p className="text-small text-ink-soft/85">先选题材池</p>
              )}
              {subError && <p id="sub-error" className="mt-1 text-micro leading-relaxed text-danger-ink">{subError}</p>}
            </div>

            <div className="mt-4">
              <Field
                id="field-tags"
                /* 计数器跟「具体题材」一样放在 label 行右侧：三列不等高的根源是
                   有的 Field 头上多一行、有的把计数塞在控件底部多占 20px */
                label={
                  <>
                    标签（3–5 个）
                    <span className="text-danger-dot">*</span>
                    <span className="ml-auto text-small font-normal tabular-nums text-ink-soft/85">
                      {draft.tags.length} / 5
                    </span>
                  </>
                }
                error={tagsError}
              >
                <TagInput
                  value={draft.tags}
                  onChange={(tags) => patch({ tags })}
                  suggestions={tagPool}
                  max={5}
                  showCount={false}
                  placeholder="回车添加，如：规则怪谈"
                />
              </Field>
            </div>

            <div className="mt-4">
              <Field
                label="一句话题材描述"
                hint={
                  (draft.topicLine ?? '').length > 40
                    ? `超出 ${(draft.topicLine ?? '').length - 40} 字，压到 40 字以内（${(draft.topicLine ?? '').length}/40）`
                    : `不要求是卖点，只要能让别人一秒知道这是什么书。最多 40 字（${(draft.topicLine ?? '').length}/40）。`
                }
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
          >
            <div id="field-pitch" className={`scroll-mt-28 ${pitchError ? 'is-invalid' : ''}`}>
              <Textarea
                aria-label="一句话卖点"
                /* grow：卖点上限 PITCH_MAX 字，960 宽下 3 行装不完，以前要拖右下角才知道自己写了什么。
                   上限 384px 由 ui.tsx 的 Textarea 收口，超过就内部滚动。
                   数字一律取常量：以前这里写死 200，lib 里改了上限，输入框就还在按老数拦。 */
                grow
                rows={2}
                className="min-h-[84px]"
                value={draft.pitch}
                maxLength={PITCH_MAX}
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
                {pitchLen} / {PITCH_MAX} 字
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
            {/* 第五批 L6：拍板入口。证据是「功课做没做」，拍板是「这本题材到底写不写」——
                以前后者只能从项目库/导入里带进来，页面看完证据却没有落笔的地方。
                放在证据区最后一条横线下面，是因为它读的就是上面这四条。 */}
            <div data-testid="verdict-bar" className="mt-3 border-t border-line/70 pt-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-small font-medium text-ink">
                  看完证据，这本题材做不做？
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {VERDICTS.map((v) => {
                    const on = draft.verdict === v.value
                    return (
                      <button
                        key={v.value}
                        type="button"
                        data-testid={`verdict-${v.value}`}
                        disabled={readOnly}
                        aria-pressed={on}
                        title={v.desc}
                        onClick={() => pickVerdict(v.value)}
                        className={`min-h-7 rounded-lg border px-2.5 py-1 text-small transition-colors ${
                          on
                            ? 'border-brand bg-brand/[0.06] font-medium text-ink'
                            : 'border-line bg-surface text-ink-soft hover:border-ink-soft/60'
                        } disabled:cursor-not-allowed disabled:opacity-60`}
                      >
                        {v.label}
                      </button>
                    )
                  })}
                </div>
              </div>
              {voted ? (
                <div className="mt-2 space-y-1.5">
                  <Input
                    aria-label="拍板的理由"
                    placeholder={
                      draft.verdict === 'not'
                        ? '为什么不做？半年后翻到这本，你得看得懂自己当时的判断'
                        : '一句话理由（可后补）'
                    }
                    value={draft.verdictNote ?? ''}
                    onChange={(e) => patch({ verdictNote: e.target.value })}
                    disabled={readOnly}
                  />
                  <p
                    className={`text-micro leading-relaxed ${
                      verdictHint.tone === 'warn' ? 'text-warn-ink' : 'text-ink-soft/85'
                    }`}
                  >
                    {verdictHint.text}
                  </p>
                </div>
              ) : (
                <p className="mt-1 text-micro leading-relaxed text-ink-soft/85">
          定了会带到项目库与方向页，决定那边要你补什么。再点一次同一个按钮就是取消。
                </p>
              )}
            </div>
          </Section>
          </div>
        </div>

        <aside className="setup-aside sticky top-[4.5rem] max-h-[calc(100vh-6rem)] self-start overflow-y-auto pb-4">
          {/* 第四批 L1：主栏 ≤860 时，这一条顶到最上面，默认只报一行数；点开才是三张卡 */}
          <button
            type="button"
            className="setup-strip min-h-8 w-full items-center gap-2 rounded-xl border border-line bg-surface px-3 py-1.5 text-left text-small text-ink transition-colors hover:border-brand/45"
            aria-expanded={asideOpen}
            aria-controls="setup-aside-body"
            onClick={() => setAsideOpen((v) => !v)}
          >
            <span className="font-semibold">选题体检</span>
            <span className="tabular-nums text-ink-soft/85">
              {overall.passed}/{overall.total}
            </span>
            <span className={`truncate ${overall.ok ? 'text-brand' : 'text-warn-ink'}`}>
              {overall.ok ? '11 项都过了' : `差 ${overall.total - overall.passed} 项`}
            </span>
            {draft.channel && <Badge tone="brand">{draft.channel}</Badge>}
            {/* 第五批（收尾第 1 件）：横条上也要看得见字数进度。
               L1 把右栏收成一条之后，960 下「已写 / 目标」只剩点开才看得到，
               「体检 9/11」能说明功课做没做，说不出书写到哪儿了。 */}
            {draft.targetWords > 0 && (
              <span
                data-testid="strip-progress"
                className="shrink-0 whitespace-nowrap tabular-nums text-micro text-ink-soft/85"
              >
                已写 {wan(writtenWords)} / {wan(draft.targetWords)} 万
              </span>
            )}
            <span className="ml-auto shrink-0 text-micro text-ink-soft/70">{asideOpen ? '收起' : '展开'}</span>
          </button>
          <div
            id="setup-aside-body"
            className={`setup-aside-body space-y-4 ${asideOpen ? 'is-open' : ''}`}
            >
            <div
              className={`rounded-xl border p-4 transition-[color,background-color,border-color,box-shadow,transform,opacity] ${
                overall.ok ? 'border-brand/45 bg-brand/[0.04]' : 'border-line bg-surface'
              }`}
            >
              {/* 标题栏就是总数：表单 7 + 证据 4 = 11，和 Hero 的环同一个数 */}
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-small font-semibold">选题体检</span>
                <span className="tabular-nums text-small text-ink-soft/85">
                  {overall.passed} <span className="text-ink-soft/50">/</span> {overall.total}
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
                  <p className="text-micro leading-relaxed text-ink-soft/85">
                    {checks.some((c) => c.empty)
                      ? '灰圈是还没填，点一下直接跳到对应输入框。'
                      : '点一下没过的项，直接跳到对应输入框。'}
                  </p>
                )}
              </div>
              {/* 证据层单独一行：表单填完≠①做完，这句话要一直在卡里，不能在别处才说 */}
              <button
                type="button"
                onClick={() => document.getElementById('sec-market')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                className="mt-3 flex w-full items-center gap-1.5 rounded-lg border border-line/80 bg-paper/50 px-2.5 py-1.5 text-left text-small transition-colors hover:border-brand/45"
              >
                <span className={marketGate.ok ? 'text-brand' : 'text-warn-ink'} aria-hidden>
                  {marketGate.ok ? '●' : '○'}
                </span>
                <span className="shrink-0 text-ink">
                  市场证据 <span className="tabular-nums">{marketGate.done}/{marketGate.total}</span>
                </span>
                {/* 行内只报「差几项」：名字太长会在 300px 的右栏里被截成「还差：扫榜、…」，
                    具体缺哪三件由下面那句整句说全 */}
                <span className="min-w-0 flex-1 truncate text-micro text-ink-soft/85">
                  {marketGate.ok ? '扫榜 / 对标 / 卖点 / 避雷 都有据' : `还差 ${evidenceLeft} 项`}
                </span>
                <span className="shrink-0 text-micro text-ink-soft/60">{marketGate.ok ? '看看' : '去补'}</span>
              </button>
              <div className="mt-3 border-t border-line pt-3">
                <p className={`text-small leading-relaxed ${overall.ok ? 'text-ink-soft/85' : 'text-warn-ink'}`}>
                  {overall.ok
                    ? `${overall.total} 项都过了。门槛而已，念一遍卖点再走。`
                    : formReady && !marketGate.ok
                      ? `表单 ${checks.length} 项填完了，证据还差 ${evidenceLeft} 项（${openEvidence.join('、')}）。`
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

            <div id="sec-length" className="cq scroll-mt-24">
            <Section title="篇幅与更新（倒推产能）" desc="先把字数与节奏定死，再决定日更能不能撑住。">
              <div className="grid gap-4 grid-cols-3 cq-length">
                <Field id="field-target" label="目标总字数" error={targetError} hint={targetRangeHint}>
                  <WanInput
                    label="目标总字数（万）"
                    value={draft.targetWords}
                    max={MAX_TARGET_WORDS}
                    onCommit={(n) => patch({ targetWords: n })}
                  />
                  <Presets
                    list={targetPresetList}
                    current={draft.targetWords}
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
                    value={draft.dailyWords || ''}
                    onChange={(e) => patch({ dailyWords: toInt(e.target.value, MAX_DAILY_WORDS) })}
                  />
                  <Presets
                    list={[3000, 6000, 9000]}
                    current={draft.dailyWords}
                    suffix=" 字"
                    onPick={(v) => patch({ dailyWords: v })}
                  />
                  {channelDef?.dailyHint && (
                    <p className="mt-1 text-small leading-relaxed text-ink-soft/85">{channelDef.dailyHint}</p>
                  )}
                </Field>
                <Field
                  id="field-chapter"
                  label="单章字数"
                  error={chapterError}
                  hint={chapterHint}
                >
                  <Input
                    type="number"
                    min={0}
                    max={MAX_CHAPTER_WORDS}
                    value={draft.chapterWords || ''}
                    onChange={(e) => patch({ chapterWords: toInt(e.target.value, MAX_CHAPTER_WORDS) })}
                  />
                  <Presets
                    list={chapterPresetList}
                    current={draft.chapterWords}
                    suffix=" 字"
                    onPick={(v) => patch({ chapterWords: v })}
                  />
                </Field>
              </div>
  
              <details data-testid="length-more" className="mt-3 rounded-lg border border-line bg-paper/50 px-3 py-2">
                <summary className="flex cursor-pointer list-none items-center gap-2 text-small [&::-webkit-details-marker]:hidden">
                  <span className="font-medium text-ink">存稿 · 休息日</span>
                  <span className="text-ink-soft/85">断更能顶几天</span>
                  <span className="ml-auto tabular-nums text-ink-soft/85">
                    {draft.stockWords > 0 ? `存稿 ${Math.round(draft.stockWords / 100) / 100} 万` : '未填'}
                  </span>
                </summary>
                <p className="mt-2 text-micro leading-relaxed text-ink-soft/85">
                  存稿不算进度：上面「已写」只认正文，存稿只决定断更能顶几天。
                </p>
                <div className="mt-3 grid gap-3">
                  <Field id="field-stock" label="现有存稿字数">
                    <WanInput
                      label="现有存稿字数（万）"
                      value={draft.stockWords}
                      max={MAX_TARGET_WORDS}
                      onCommit={(n) => patch({ stockWords: n })}
                    />
                  </Field>
                  {/* 休息日决定完本月份：运营页说「在①选题里定」，以前这页根本没有这个入口 */}
                  <Field
                    id="field-rest"
                    label="每周休息天数"
                    hint="0–6 天，算进上面的完本月份；只影响倒推，不写进正文"
                  >
                    <Input
                      type="number"
                      min={0}
                      max={6}
                      aria-label="每周休息天数"
                      value={draft.restDays ?? 0}
                      onChange={(e) => patch({ restDays: Math.min(6, Math.max(0, toInt(e.target.value, 6))) })}
                    />
                  </Field>
                </div>
              </details>
  
              {/* 三个数说三件事：写了多少（真实正文）、还差多少、按这个日更要写多少天。
                  以前第一格是「存稿覆盖」——拿存稿冒充进度，一个字没写也能显示 27%。
                  目标字数还没定时这三个数没有意义（全是 0 和 —），整行不出现，页也不白长。 */}
              {draft.targetWords > 0 && (
                <div className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1.5 text-small text-ink-soft">
                  <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
                    已写
                    <span className="font-serif text-stat leading-none tabular-nums text-ink">{wan(writtenWords)}</span>
                    万字
                    <span className="tabular-nums text-ink-soft/70">（{writtenPct}%）</span>
                  </span>
                  <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
                    还差
                    <span className="font-serif text-stat leading-none tabular-nums text-ink">{wan(gapWords)}</span>
                    万字
                  </span>
                  <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
                    纯写
                    <span className="font-serif text-stat leading-none tabular-nums text-ink">
                      {draft.dailyWords ? writeDays : '—'}
                    </span>
                    天
                  </span>
                  <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
                    存稿能顶
                    <span className="font-serif text-stat leading-none tabular-nums text-ink">
                      {draft.dailyWords ? stockDays : '—'}
                    </span>
                    天
                  </span>
                  {/* 完本月份是按「每周休 N 天」算的：这个前提要跟月份一起出现，不能藏在别处 */}
                  {(draft.restDays ?? 0) > 0 && (
                    <span className="whitespace-nowrap text-ink-soft/70">按每周休 {draft.restDays} 天</span>
                  )}
                </div>
              )}
  
              {/* 休息日以前只能看不能改：运营页写着「在①选题里定」，选题页却没有这个入口。
                  它和存稿同属「产能参数」，一起收进折叠区，页面上只留一句「按每周休 N 天」。 */}
  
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
        </aside>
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
                {examplesFor(subs[0] ?? draft.genreGroup).map((x) => (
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
        /* 收口条跟环、右栏卡同一组数：表单 7 项 + 证据 4 项，缺哪一项就点哪一项 */
        items={[
          ...checks.map(({ label, ok }) => ({ label, ok })),
          ...marketGate.items.map(({ label, ok }) => ({ label, ok })),
        ]}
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


