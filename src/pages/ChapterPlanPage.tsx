import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import type { KeyboardEvent as GridKeyEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'
import { chaptersOf, projectById } from '../db/queries'
import type { ChapterRow, ID, TrashRow } from '../db/types'
import { can, ROLE_HINT } from '../lib/permission'
import { useRole } from '../lib/useRole'
import { RequireProject } from '../components/RequireProject'
import { CharacterPicker } from '../components/CharacterPicker'
import { ConfirmButton } from '../components/ConfirmButton'
import { DirectionRuler } from '../components/DirectionRuler'
import { PageSkeleton, Badge, Btn, Checkbox, EmptyHint, Input, PageHeader, Section, Select, TableBox, THead, Td, Th, Tr, Textarea, tableCell as cell, tableTh as th, tableThSticky as ths } from '../components/ui'
import { NextStepBar } from '../components/NextStepBar'
import { Dialog } from '../components/Dialog'
import { Popover } from '../components/Popover'
import { PlanHistoryDrawer } from '../components/PlanHistoryDrawer'
import { ChapterStats } from '../components/ChapterStats'
import { TrashPanel } from '../components/TrashPanel'
import { ChapterSettingBrief } from '../components/ChapterSettingBrief'
import { MaterialPicker } from '../components/MaterialPicker'
import { EmptyGuide } from '../components/EmptyGuide'
import { ScrollFade } from '../components/ScrollFade'
import { useApp } from '../store/app'
import { HOOK_TYPES, PLEASURE_TYPES } from '../lib/options'
import { countWords, computeAlarms, DEFAULT_ALARMS, type AlarmConfig, type Alarm, type AlarmCode } from '../lib/rules'
import { listTrash, purgeTrash, restoreChapter, trashChapter } from '../lib/trash'
import { volumeLabel, volumeRange, chapterVolume, chapterRange, volumeSortKey, chapterWordsFallback } from '../lib/volumes'
import { sanitizeChapterRow, safeStoryDay, safeWordTarget } from '../lib/chapterSanitize'
import { buildBatchPatch, EMPTY_BATCH_FORM } from '../lib/chapterBatch'
import { chapterDirectionHint } from '../lib/directionBrief'
import { chapterStatus } from '../lib/chapterStatus'
import { parseImportLines, type ImportMode, type ImportRow } from '../lib/chapterImport'
import { pickChapterTemplate } from '../lib/chapterTemplates'
import { listPlanHistory, snapshotPlan, extractPlan, ensureBaselineSnapshot } from '../lib/planHistory'
import { isDone, statusLabel, STATUS_OPTIONS } from '../lib/chapterStatusValue'
import { insertAt } from '../lib/insertMaterial'
import type { ChapterStatus } from '../db/types'
import type { PlanSnapshotFields, SnapshotRow } from '../db/types'
import {
  sanitizeViews,
  saveViewInto,
  deleteViewFrom,
  readLegacyViews,
  clearLegacyViews,
  type ChapterView,
  type ChapterViewFilter,
} from '../lib/chapterViews'
import { readDensity, saveDensity, nextDensity, DENSITY_LABEL, rowHeight, type ChapterDensity } from '../lib/chapterDensity'
import { groupChapters, fieldOptions, readGroupMode, saveGroupMode, type GroupMode } from '../lib/chapterGroup'
import { readCols, saveCols, clampCol, readHiddenCols, saveHiddenCols, COL_DEFAULTS, type ColKey } from '../lib/chapterCols'
import { safeGet, safeSet } from '../lib/storage'
import { othersIn } from '../lib/presence'
import {
  pushUndo,
  popUndo,
  loadUndoStack,
  saveUndoStack,
  type UndoEntry,
  type UndoStep,
} from '../lib/chapterUndo'
import { reorderChapters } from '../lib/renumber'
import { noteError } from '../lib/errorLog'
import { toast } from '../lib/toast'
import { registerFlusher } from '../lib/flush'
import { hasLive } from '../lib/characterRefs'


/** 表头高度（密度档位不改表头） */
const HEAD_H = 36
/** 一屏至少先铺这么多行，滚动时再按窗口换 */
const WIN = 80


/** 节奏带一段最多画这么多章：再密一格不到 2px，看着像条脏线。超出的分段翻页看 */
const STRIP_MAX = 240

/**
 * 报警分类：同一类合并成一行。
 * 作者是按类型改的（爽点断了 / 钩子断了 / 人物丢了 / 字数偏了），不是按卷改的 ——
 * 按卷分组会把同类问题拆到十几张几乎同文的卡片里。
 */
const ALARM_KIND: Record<AlarmCode, { label: string; hint: string; unit: string }> = {
  'no-pleasure': { label: '连续无爽点', hint: '整段没有爽点，读者就是在这里掉的', unit: '段' },
  'no-hook': { label: '连续无钩子', hint: '章末不给钩子，下一章就没人点开', unit: '段' },
  'char-gap': { label: '人物', hint: '有功能位却没戏份', unit: '人' },
  'word-dev': { label: '字数偏离', hint: '离目标字数太远的章', unit: '章' },
}
const ALARM_KIND_ORDER: AlarmCode[] = ['no-pleasure', 'no-hook', 'char-gap', 'word-dev']

/** 一条报警在摘要里的短标签：能跳的写章号，人物的写人名 */
function alarmChip(a: Alarm): string {
  if (a.code === 'no-pleasure' || a.code === 'no-hook') {
    const m = /^第 ([\d–-]+) 章/.exec(a.title)
    return m ? `第 ${m[1]} 章` : a.title
  }
  if (a.code === 'char-gap') {
    const m = /人物「(.+?)」/.exec(a.title)
    const who = m ? m[1] : a.title
    return a.id.endsWith('-never') ? `${who} · 未出场` : `${who} · 中段消失`
  }
  if (a.code === 'word-dev') {
    const m = /^第 (\d+) 章字数偏离目标：(.+)$/.exec(a.title)
    return m ? `第 ${m[1]} 章 · ${m[2]}` : a.title
  }
  return a.title
}


function ChapterPlanInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  const globalAlarms = useApp((s) => s.alarms)
  const navigate = useNavigate()

  const role = useRole()
  /** 细纲是规划产物：作者 / 编辑可写，运营 / 只读只看 */
  const canEdit = can(role, 'plan')
  const readOnly = !canEdit

  const chapters = useLiveQuery(
    () =>
      chaptersOf(projectId).then((rows) =>
        rows.map((r) => sanitizeChapterRow(r, chapterWordsFallback(0))),
      ),
    [projectId],
  )
  const characters = useLiveQuery(
    () => db.characters.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  /** B3 / C-P0-3：出场名单按活人算 —— 已删人物的 id 不算「这一章有人」 */
  const aliveChars = useMemo(
    () => new Set((characters ?? []).map((c) => c.id).filter((x): x is number => x != null)),
    [characters],
  )
  const volumes = useLiveQuery(
    () => db.volumes.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  const project = useLiveQuery(() => projectById(projectId), [projectId])
  /** 细纲的钩子 / 爽点要跟方向页定的主线对得上，这里只在偏了的时候提一句 */
  const dir = useLiveQuery(() => db.direction.get(projectId), [projectId])
  // 有效阈值 = 默认 → 全局 → 本书覆盖；本书没单独调过就跟全局走
  const alarmsCfg = useMemo(
    () => ({ ...DEFAULT_ALARMS, ...globalAlarms, ...(project?.alarms ?? {}) }),
    [globalAlarms, project],
  )
  const patchProjectAlarms = async (patch: Partial<AlarmConfig>) => {
    if (!canEdit) return
    await db.projects.update(projectId, {
      alarms: { ...(project?.alarms ?? {}), ...patch },
      updatedAt: Date.now(),
    })
  }
  /** 阈值生效优先级：默认 → 全局 → 本书覆盖；标注当前值来自哪一层 */
  const alarmSource = (key: keyof AlarmConfig): 'book' | 'global' | 'default' => {
    if (project?.alarms && key in project.alarms) return 'book'
    if (globalAlarms[key] !== DEFAULT_ALARMS[key]) return 'global'
    return 'default'
  }
  const alarmSourceLabel = (key: keyof AlarmConfig) =>
    ({ book: '本书覆盖', global: '跟随全局', default: '默认' })[alarmSource(key)]
  const hasBookAlarm = Object.keys(project?.alarms ?? {}).length > 0
  /** 只清本书覆盖，不碰全局；清完生效值回到全局 / 默认 */
  const resetProjectAlarms = async () => {
    if (!canEdit) return
    await db.projects.update(projectId, { alarms: {}, updatedAt: Date.now() })
    toast('已恢复本书阈值为默认 / 全局值')
  }
  const trash = useLiveQuery(() => listTrash(projectId), [projectId], [] as TrashRow[])

  /** 未刷进库的字段级改动：20ms 防抖合并，关页 / 切走由 flusher 强制落盘 */
  const pending = useRef(new Map<ID, Partial<ChapterRow>>())
  const timers = useRef(new Map<ID, ReturnType<typeof setTimeout>>())
  /**
   * 兜底落盘必须拿到「最新一版」writeRow：flusher 在首屏骨架态就注册（依赖 []），
   * 那一轮组件在早退前根本没执行到 writeRow 的定义；闭包直接引用会踩 TDZ，
   * 先把 pending 删空再抛错，异常又被 flushAllWrites 吞掉 —— 改动静默丢失。
   */
  const writeRowRef = useRef<((id: ID, patch: Partial<ChapterRow>) => Promise<void>) | null>(null)
  /** 取消某章还没落库的补丁：恢复历史 / 批量 / 覆盖导入 / 撤销前调用，防旧草稿回写 */
  const cancelPending = (id: ID) => {
    const t = timers.current.get(id)
    if (t) clearTimeout(t)
    timers.current.delete(id)
    pending.current.delete(id)
  }
  const cancelAllPending = () => {
    for (const t of timers.current.values()) clearTimeout(t)
    timers.current.clear()
    pending.current.clear()
  }

  const [importing, setImporting] = useState(false)
  /** 导入写库中：只用于禁用导入键防重复点击；与弹窗开关 importing 分离，避免打开弹窗就把导入键锁死 */
  const [importBusy, setImportBusy] = useState(false)
  const [adding, setAdding] = useState(false)
  const [importText, setImportText] = useState('')
  const [insertNOpen, setInsertNOpen] = useState(false)
  const [insertN, setInsertN] = useState('5')
  const [importMode, setImportMode] = useState<ImportMode>('append')
  /** 覆盖导入的两步确认：第一次只 arm，第二次才真写库；切模式 / 关弹窗即撤销 */
  const [armReplace, setArmReplace] = useState(false)
  const [showCfg, setShowCfg] = useState(false)
  const [showTrash, setShowTrash] = useState(false)
  const [alarmFilter, setAlarmFilter] = useState<'all' | 'red' | 'yellow'>('all')
  /** 报警摘要默认每类最多列 8 条，多的收在「还有 N 段」里 */
  const [showAllAlarms, setShowAllAlarms] = useState(false)
  const [fStatus, setFStatus] = useState<'all' | 'draft' | 'done'>('all')
  const [fGap, setFGap] = useState<'all' | 'goal' | 'conflict' | 'hook' | 'pleasure' | 'people'>('all')
  const [fHook, setFHook] = useState<'all' | string>('all')
  const [fPleasure, setFPleasure] = useState<'all' | string>('all')
  const [fBody, setFBody] = useState<'all' | 'has' | 'none'>('all')
  const [fAlarm, setFAlarm] = useState<'all' | 'red' | 'yellow'>('all')
  const [fVolume, setFVolume] = useState<string>('all')
  /** 分组查看：按卷 / 按支线 / 按视角（本机记忆） */
  const [groupMode, setGroupMode] = useState<GroupMode>(() => readGroupMode())
  const [fSideLine, setFSideLine] = useState<string>('all')
  const [fViewpoint, setFViewpoint] = useState<string>('all')

  /** 多选勾选：只对当前可见的章生效；批量改只改「可见 ∩ 已选」 */
  const [selected, setSelected] = useState<Set<ID>>(new Set())
  /** 框选拉框：相对表格容器的矩形；null = 未拉框 */
  const [rubber, setRubber] = useState<{ anchorX: number; anchorY: number; x: number; y: number } | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const rubberCleanup = useRef<(() => void) | null>(null)

  /** 结构操作撤销栈（localStorage 持久化、按项目隔离）；undoCount 驱动撤销按钮禁用态 */
  const undoStack = useRef<UndoEntry[]>(loadUndoStack(projectId))
  const [undoCount, setUndoCount] = useState(() => undoStack.current.length)

  // 切换项目：换栈并同步按钮态（useRef 初始值只在挂载时算一次）
  useEffect(() => {
    undoStack.current = loadUndoStack(projectId)
    setUndoCount(undoStack.current.length)
  }, [projectId])

  const pushUndoEntry = (label: string, steps: UndoStep[]) => {
    undoStack.current = pushUndo(undoStack.current, { label, steps })
    setUndoCount(undoStack.current.length)
    saveUndoStack(projectId, undoStack.current)
  }

  /** 把一条可序列化命令重建成 db 调用（命令是纯数据，刷新后照样能执行） */
  const runUndoSteps = async (steps: UndoStep[]) => {
    for (const step of steps) {
      if (step.op === 'delete') {
        await db.transaction('rw', db.chapters, async () => {
          for (const id of step.ids) await db.chapters.delete(id)
        })
      } else if (step.op === 'reorder') {
        await reorderChapters(projectId, step.ordered)
      } else if (step.op === 'restoreBackup') {
        cancelAllPending()
        await db.transaction('rw', db.chapters, db.trash, async () => {
          for (const id of step.deleteIds) await db.chapters.delete(id)
          for (const row of step.rows) await db.chapters.put(row)
          for (const id of step.trashIds) await db.trash.delete(id)
        })
      } else {
        await db.transaction('rw', db.chapters, async () => {
          for (const old of step.rows) {
            cancelPending(old.id)
            const fresh = await db.chapters.get(old.id)
            if (!fresh) continue
            // 别窗在这期间改过这一章：不覆盖（与字段级保存同一口径）
            if (old.beforeUpdatedAt != null && fresh.updatedAt > old.beforeUpdatedAt) continue
            await db.chapters.update(old.id, { ...old.patch, updatedAt: Date.now() })
          }
        })
      }
    }
  }

  const doUndo = async () => {
    // 只读身份不能靠 Ctrl+Z 绕过写库：撤销按钮在只读时隐藏，但快捷键是全局监听的
    if (!canEdit) return
    const popped = popUndo(undoStack.current)
    if (!popped) return
    try {
      await runUndoSteps(popped.entry.steps)
      // 成功后才出栈：失败时命令还在，用户可以再点一次重试（步骤本身可重复执行）
      undoStack.current = popped.rest
      setUndoCount(undoStack.current.length)
      saveUndoStack(projectId, undoStack.current)
    } catch (e) {
      noteError(e, 'chapter-undo')
      toast('撤销失败，改动可能没完全回退；命令已保留，可再点一次', 'error')
    }
  }
  /** 批量改表单：keep = 不改；钩子/爽点可选清空，状态改草稿/定稿，目标字数留空 = 不改 */
  const [bHook, setBHook] = useState('keep')
  const [bPleasure, setBPleasure] = useState('keep')
  const [bStatus, setBStatus] = useState<'keep' | ChapterStatus>('keep')
  const [bWordTarget, setBWordTarget] = useState('')
  const [q, setQ] = useState('')
  /** 常用视图：本书已存的筛选组合（存项目行，随备份 / 同步带走）；activeViewId 为 null = 当前是自定义筛选 */
  const [views, setViews] = useState<ChapterView[]>(() => sanitizeViews(project?.planViews))
  const [activeViewId, setActiveViewId] = useState<string | null>(null)
  const [saveOpen, setSaveOpen] = useState(false)
  const [viewName, setViewName] = useState('')
  const [flash, setFlash] = useState<number | null>(null)
  const [editorId, setEditorId] = useState<ID | null>(null)
  const [draftGoal, setDraftGoal] = useState('')
  const [draftConflict, setDraftConflict] = useState('')
  /** 细纲弹窗里的「取素材」：插到最近编辑的那个字段的光标处，不用切到素材页复制粘贴 */
  const [matOpen, setMatOpen] = useState(false)
  const [matField, setMatField] = useState<'goal' | 'conflict'>('goal')
  const goalEl = useRef<HTMLTextAreaElement | null>(null)
  const confEl = useRef<HTMLTextAreaElement | null>(null)
  // P3-1 细纲历史版本：打开某章的历史抽屉 + 列表 + 二次确认
  const [historyId, setHistoryId] = useState<ID | null>(null)
  const [planSnaps, setPlanSnaps] = useState<SnapshotRow[]>([])
  const [confirmSnapId, setConfirmSnapId] = useState<ID | null>(null)
  /** 恢复历史后整表行重挂载一次：input 用 defaultValue，liveQuery 回声不会回填已挂载的框 */
  const [gridEpoch, setGridEpoch] = useState(0)
  const dragId = useRef<number | null>(null)
  /** 手势拖拽经过的目标行（高亮插入位置）；null = 未悬停在某章上 */
  const [dragOverId, setDragOverId] = useState<ID | null>(null)
  const dragOverIdRef = useRef<ID | null>(null)
  const dragCleanup = useRef<(() => void) | null>(null)

  /** 细纲列表密度：宽松 / 紧凑 / 密集，本机保存；只改行距字号，不改数据 */
  const [density, setDensity] = useState<ChapterDensity>(() => readDensity())
  const rowH = rowHeight(density)
  const cycleDensity = () => {
    const next = nextDensity(density)
    setDensity(next)
    saveDensity(next)
  }
  /** 第18项：筛选分两层。常用 3 个常驻，其余收进「高级筛选」；视图保存逻辑不动 */
  const [advancedOpen, setAdvancedOpen] = useState(false)
  /** 第21项：节奏带图例首次看到时高亮一次，之后收进常规说明 */
  const [legendSeen, setLegendSeen] = useState(() => safeGet('nf:rhythm-legend') === '1')
  /** 高级筛选里是否有非默认值：给按钮一个小红点，避免收起后忘了还在生效 */
  const advancedActive = fSideLine !== 'all' || fViewpoint !== 'all' || fAlarm !== 'all' || fHook !== 'all' || fPleasure !== 'all' || fBody !== 'all'

  /** 第20项：列显隐。隐藏的列用 CSS nth-child 收起，不碰虚拟滚动的列宽合计（行高不受影响） */
  const [hiddenCols, setHiddenCols] = useState<ColKey[]>(() => readHiddenCols(projectId))
  const toggleCol = (k: ColKey) => {
    const all = Object.keys(COL_DEFAULTS) as ColKey[]
    const next = hiddenCols.includes(k) ? hiddenCols.filter((x) => x !== k) : [...hiddenCols, k]
    // 至少留一列内容：全隐藏时拒绝
    if (next.length >= all.length) return
    setHiddenCols(next)
    saveHiddenCols(projectId, next)
  }
  /** 列 → 表格 nth-child 序号（勾选=1、标题=2、操作=12 固定，其余按表头顺序） */
  const COL_NTH: Record<ColKey, number> = { storyDay: 3, goal: 4, conflict: 5, hook: 6, pleasure: 7, people: 8, wordTarget: 9, words: 10, status: 11 }
  const hideRule = hiddenCols.map((k) => `n${COL_NTH[k]}`).join(' ')

  /** 宽表列宽：本机按项目隔离；拖表头右缘改宽，松手保存回 localStorage */
  const [cols, setCols] = useState<Record<ColKey, number>>(() => readCols(projectId))
  const colsRef = useRef(cols)
  colsRef.current = cols
  const colDrag = useRef<{ key: ColKey; startX: number; startW: number } | null>(null)
  const colDragCleanup = useRef<(() => void) | null>(null)

  const onColDown = (e: ReactPointerEvent<HTMLElement>, key: ColKey) => {
    if (readOnly) return
    e.preventDefault()
    e.stopPropagation()
    colDrag.current = { key, startX: e.clientX, startW: colsRef.current[key] }
    const onMove = (ev: PointerEvent) => {
      const d = colDrag.current
      if (!d) return
      const w = clampCol(d.key, d.startW + (ev.clientX - d.startX))
      // 同步写 ref：最后一下 pointermove 的 setState 可能还没渲染，松手就存会丢掉最后一次微调
      colsRef.current = { ...colsRef.current, [d.key]: w }
      setCols(colsRef.current)
    }
    const onUp = () => {
      colDrag.current = null
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      saveCols(projectId, colsRef.current)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    colDragCleanup.current = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }

  /** 表头右缘列宽拖拽手柄：pointerdown 启动拖动（见 onColDown） */
  const colHandle = (key: ColKey) => (
    <span
      onPointerDown={(e) => onColDown(e, key)}
      className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize"
      aria-hidden
    />
  )

  /** 框选松手：选框与哪些行相交，把这些章并入选中（并集，不清已有） */
  const finishRubber = (ev: PointerEvent, anchorY: number) => {
    const wrap = wrapRef.current
    setRubber(null)
    if (!wrap) return
    const r = wrap.getBoundingClientRect()
    const y0 = Math.min(anchorY, ev.clientY - r.top)
    const y1 = Math.max(anchorY, ev.clientY - r.top)
    const ry0 = r.top + y0
    const ry1 = r.top + y1
    const tbody = wrap.querySelector('tbody')
    if (!tbody) return
    // 不能只扫已渲染的 tr[data-ch]：虚拟滚动窗口外的章没进 DOM，会选漏。
    // tbody 顶部就是内容坐标 0（layout.tops[0]）此刻的视口位置（已含滚动偏移），
    // 用它把选框视口 y 折算成内容 y，再按 layout.tops 遍历全部章节行做相交判断。
    const contentTop = tbody.getBoundingClientRect().top
    const c0 = ry0 - contentTop
    const c1 = ry1 - contentTop
    const ids: ID[] = []
    shownGroups.forEach((g, gi) => {
      const base = layout.starts[gi] + 1 // 每组首行是组头占位，章节行从其之后开始
      g.chapters.forEach((row, ci) => {
        const flat = base + ci
        const top = layout.tops[flat]
        const bottom = layout.tops[flat + 1] ?? top + rowH
        if (bottom < c0 || top > c1) return // 该行与选框 y 区间不相交
        if (row.id != null) ids.push(row.id)
      })
    })
    if (ids.length) {
      setSelected((prev) => {
        const n = new Set(prev)
        ids.forEach((id) => n.add(id))
        return n
      })
    }
  }

  /** 框选：从表体非手柄 / 非输入区按下拉框，松手完成多选 */
  const startRubber = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (readOnly || kw) return
    const target = e.target as HTMLElement
    if (target.closest('input,select,button,textarea,a,[data-drag-handle]')) return
    const wrap = wrapRef.current
    if (!wrap) return
    e.preventDefault()
    const r = wrap.getBoundingClientRect()
    const anchorX = e.clientX - r.left
    const anchorY = e.clientY - r.top
    setRubber({ anchorX, anchorY, x: anchorX, y: anchorY })
    const onMove = (ev: PointerEvent) => {
      const wr = wrap.getBoundingClientRect()
      setRubber({ anchorX, anchorY, x: ev.clientX - wr.left, y: ev.clientY - wr.top })
    }
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      rubberCleanup.current = null
      finishRubber(ev, anchorY)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    rubberCleanup.current = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }

  const sorted = useMemo(
    () => [...(chapters ?? [])].sort((a, b) => a.index - b.index),
    [chapters],
  )
  /**
   * 0 章不算报警：没有章节时谁都没出场，computeAlarms 会给每个人物报一条
   * 「尚未在任何章节出场」，那是算法的必然输出，不是问题。空态不该被假报警占满。
   */
  const alarms = useMemo(
    () => (sorted.length ? computeAlarms(sorted, characters ?? [], alarmsCfg) : []),
    [sorted, characters, alarmsCfg],
  )
  const reds = alarms.filter((a) => a.level === 'red').length
  const totalWords = sorted.reduce((s, c) => s + countWords(c.content), 0)
  const targetSum = sorted.reduce((s, c) => s + (c.wordTarget || 0), 0)
  const doneCount = sorted.filter((c) => isDone(c.status)).length
  /** 章均目标字数；覆盖率 = 已写正文字数 / 目标合计（目标为 0 时不算覆盖率） */
  const targetAvg = sorted.length ? Math.round(targetSum / sorted.length) : 0
  const coverPct = targetSum > 0 ? Math.min(100, Math.round((totalWords / targetSum) * 100)) : null

  /** 细纲完成口径：收口条、侧栏、总览、项目库主按钮同一个纯函数 */  /** 细纲完成口径：收口条、侧栏、总览、项目库主按钮同一个纯函数 */
  const chapter = chapterStatus(sorted, reds)

  /** 章号 → 报警级（红优先于黄），给章节列表按报警级过滤用 */
  const alarmLevelByIndex = useMemo(() => {
    const m = new Map<number, 'red' | 'yellow'>()
    for (const a of alarms) {
      if (a.chapterIndex == null) continue
      const lv = a.level === 'red' ? 'red' : 'yellow'
      if (m.get(a.chapterIndex) !== 'red') m.set(a.chapterIndex, lv)
    }
    return m
  }, [alarms])

  /** 粘贴内容的解析预览：落库前先列对齐、标出行内问题，确认后再写 */
  const previewRows = useMemo(
    () =>
      importText
        ? parseImportLines(importText, characters ?? [], chapterWordsFallback(project?.chapterWords ?? 0))
        : [],
    [importText, characters, project],
  )

  /** 卷首章号：节奏带上给卷与卷之间留一道白缝 */
  const volumeStarts = useMemo(() => {
    const set = new Set<number>()
    ;(volumes ?? []).forEach((v) => {
      if (v.fromChapter != null && v.toChapter != null) set.add(Number(v.fromChapter))
    })
    return set
  }, [volumes])

  const indexById = useMemo(() => {
    const m = new Map<ID, number>()
    sorted.forEach((c, i) => m.set(c.id!, i))
    return m
  }, [sorted])

  const kw = q.trim().toLowerCase()
  const nameById = useMemo(() => {
    const m = new Map<ID, string>()
    ;(characters ?? []).forEach((c) => m.set(c.id!, c.name))
    return m
  }, [characters])
  const visible = useMemo(() => {
    const terms = kw.split(/\s+/).filter(Boolean)
    return sorted.filter((c) => {
      // 多维筛选：卷 / 状态 / 缺字段 / 报警级 / 钩子 / 爽点 / 有无正文，互相叠加
      if (fStatus === 'done' && !isDone(c.status)) return false
      if (fStatus === 'draft' && isDone(c.status)) return false
      if (fGap !== 'all') {
        const filled: Record<Exclude<typeof fGap, 'all'>, boolean> = {
          goal: !!(c.goal ?? '').trim(),
          conflict: !!(c.conflict ?? '').trim(),
          hook: !!c.hookType,
          pleasure: !!c.pleasureType,
          people: hasLive(c.characterIds, aliveChars),
        }
        if (filled[fGap]) return false
      }
      if (fHook !== 'all' && c.hookType !== fHook) return false
      if (fPleasure !== 'all' && c.pleasureType !== fPleasure) return false
      if (fBody !== 'all') {
        const hasBody = !!(c.content ?? '').trim()
        if (fBody === 'has' ? !hasBody : hasBody) return false
      }
      if (fAlarm !== 'all' && alarmLevelByIndex.get(c.index) !== fAlarm) return false
      if (fVolume !== 'all') {
        const v = chapterVolume(volumes ?? [], c.index)
        const vid = v ? String(v.id) : 'none'
        if (vid !== fVolume) return false
      }
      if (fSideLine !== 'all' && (c.sideLine ?? '').trim() !== fSideLine) return false
      if (fViewpoint !== 'all' && (c.viewpoint ?? '').trim() !== fViewpoint) return false
      if (!terms.length) return true
      // 检索覆盖：章号 / 标题 / 目标 / 冲突 / 钩子类型 / 爽点类型 / 状态 / 故事天 / 人物名
      const hay = [
        String(c.index),
        c.title ?? '',
        c.goal ?? '',
        c.conflict ?? '',
        c.hookType ?? '',
        c.pleasureType ?? '',
        statusLabel(c.status),
        c.storyDay != null ? `第 ${c.storyDay} 天` : '',
        (c.characterIds ?? []).map((id) => nameById.get(id) ?? '').join(' '),
      ]
        .join(' ')
        .toLowerCase()
      return terms.every((t) => hay.includes(t))
    })
  }, [
    sorted, kw, nameById, volumes, alarmLevelByIndex,
    fStatus, fGap, fHook, fPleasure, fBody, fAlarm, fVolume, fSideLine, fViewpoint,
  ])

  const filterActive =
    fStatus !== 'all' || fGap !== 'all' || fHook !== 'all' || fPleasure !== 'all' ||
    fBody !== 'all' || fAlarm !== 'all' || fVolume !== 'all' ||
    fSideLine !== 'all' || fViewpoint !== 'all' || kw !== ''

  const resetFilters = () => {
    setQ('')
    setFStatus('all')
    setFGap('all')
    setFHook('all')
    setFPleasure('all')
    setFBody('all')
    setFAlarm('all')
    setFVolume('all')
    setFSideLine('all')
    setFViewpoint('all')
    setActiveViewId(null)
  }

  /** 当前筛选快照：存进常用视图前先取这份口径 */
  const currentFilter = (): ChapterViewFilter => ({
    q,
    fVolume,
    fStatus,
    fGap,
    fHook,
    fPleasure,
    fBody,
    fAlarm,
    fSideLine,
    fViewpoint,
  })

  /** 套用已存视图：把筛选组合整套回填，并标记当前激活的视图 */
  const applyView = (v: ChapterView) => {
    const f = v.filter
    setQ(f.q)
    setFVolume(f.fVolume)
    setFStatus(f.fStatus)
    setFGap(f.fGap)
    setFHook(f.fHook)
    setFPleasure(f.fPleasure)
    setFBody(f.fBody)
    setFAlarm(f.fAlarm)
    setFSideLine(f.fSideLine)
    setFViewpoint(f.fViewpoint)
    setActiveViewId(v.id)
  }

  /** 手动改任一筛选即脱离已存视图：当前是自定义组合 */
  const touchFilter = () => setActiveViewId(null)

  const commitSaveView = async () => {
    const name = viewName.trim()
    if (!name) return
    const next = saveViewInto(views, name, currentFilter())
    try {
      await db.projects.update(projectId, { planViews: next })
      setViews(next)
      const hit = next.find((v) => v.name === name)
      setActiveViewId(hit?.id ?? null)
      setSaveOpen(false)
      setViewName('')
      toast('视图已保存')
    } catch (e) {
      noteError(e, 'chapter-view-save')
      toast('视图没存进本机；再试一次', 'error')
    }
  }

  const removeActiveView = async () => {
    if (!activeViewId) return
    const next = deleteViewFrom(views, activeViewId)
    try {
      await db.projects.update(projectId, { planViews: next })
      setViews(next)
      setActiveViewId(null)
      toast('已删除视图')
    } catch (e) {
      noteError(e, 'chapter-view-delete')
      toast('视图没删掉；再试一次', 'error')
    }
  }

  /** 切换项目：重载本书视图，解除激活，避免上一本书的筛选串过来 */
  useEffect(() => {
    setViews(sanitizeViews(project?.planViews))
    setActiveViewId(null)
  }, [projectId, project?.planViews])

  /** 旧版本机键一次性迁移：项目行还没视图时，把老 localStorage 里的视图搬过来并清旧键 */
  useEffect(() => {
    if (!project || project.planViews != null) return
    const legacy = readLegacyViews(projectId)
    if (legacy.length) {
      void db.projects.update(projectId, { planViews: legacy })
      clearLegacyViews(projectId)
      setViews(legacy)
    }
  }, [project, projectId])

  /** 卸载时摘掉手势拖拽 / 列宽拖拽监听，免得监听挂在已卸载的页面上 */
  useEffect(
    () => () => {
      dragCleanup.current?.()
      colDragCleanup.current?.()
      rubberCleanup.current?.()
    },
    [],
  )

  /** Ctrl/Cmd+Z 撤销上一步结构操作；输入控件内不劫持快捷键；只读态不响应 */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'z' || !(e.metaKey || e.ctrlKey)) return
      const t = e.target as HTMLElement
      if (t.closest('input,textarea,select,[contenteditable]')) return
      if (readOnly || undoCount === 0) return
      e.preventDefault()
      void doUndo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // doUndo 每次渲染都会重建，这里只用它的当前闭包；readOnly 变化时必须重绑
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [undoCount, readOnly])


  const sideLineOptions = useMemo(() => fieldOptions(sorted, 'sideLine'), [sorted])
  const viewpointOptions = useMemo(() => fieldOptions(sorted, 'viewpoint'), [sorted])

  const grouped = useMemo(
    () => groupChapters(visible, volumes ?? [], groupMode),
    [visible, volumes, groupMode],
  )
  const hasRanges = groupMode === 'volume' && (volumes ?? []).some((v) => v.fromChapter != null && v.toChapter != null)
  // 搜的时候，一卷都没命中的不占地方
  const shownGroups = kw ? grouped.filter((g) => g.chapters.length > 0) : grouped

  // —— 细纲表窗口化 ——
  // 两千章全量渲染要建 18 万个 DOM 节点、首屏几秒；这里只渲染视口附近的行，
  // 上下各用一条撑高行占位。行高固定（人物列已收成单行），占位才准。

  const layout = useMemo(() => {
    const starts: number[] = []
    const tops: number[] = [0]
    let total = 0
    let height = 0
    for (const g of shownGroups) {
      starts.push(total)
      // 每组都有一个头部行（卷名 / 支线 / 视角），占位按头行 + 章节行算
      total++
      height += HEAD_H
      tops.push(height)
      for (let i = 0; i < g.chapters.length; i++) {
        total++
        height += rowH
        tops.push(height)
      }
    }
    return { starts, tops, total, height }
  }, [shownGroups, rowH])

  const [win, setWin] = useState({ s: 0, e: WIN })
  const [stripPage, setStripPage] = useState(0)
  useEffect(() => setWin({ s: 0, e: WIN }), [kw, projectId])

  /** 新增章节后要跟着末尾走：只认落库后的 total，别用点击那一刻的旧值 */
  const tailRef = useRef<number | null>(null)
  useEffect(() => {
    const want = tailRef.current
    if (want == null) return
    setWin({ s: Math.max(0, layout.total - 12), e: layout.total + 1 })
    const t0 = performance.now()
    const focusNew = () => {
      const tr = document.querySelector<HTMLElement>(`table tbody tr[data-ch="${want}"]`)
      if (tr) {
        tailRef.current = null
        tr.scrollIntoView({ block: 'nearest' })
        tr.querySelector<HTMLInputElement>('input')?.focus()
        return
      }
      if (performance.now() - t0 < 1500) requestAnimationFrame(focusNew)
    }
    requestAnimationFrame(focusNew)
  }, [layout.total])

  const shownAlarms = alarms.filter((a) => alarmFilter === 'all' || a.level === alarmFilter)

  /** 报警按类型归组；同类合成一行，展开才看每一条 */
  const alarmKinds = useMemo(
    () =>
      ALARM_KIND_ORDER.map((code) => ({
        code,
        ...ALARM_KIND[code],
        items: shownAlarms.filter((a) => a.code === code),
      })).filter((g) => g.items.length > 0),
    [shownAlarms],
  )

  // 关页 / 切后台兜底：把还在防抖窗口里的改动立刻写进去
  useEffect(() => {
    const flush = () => {
      for (const [id, patch] of pending.current) {
        const t = timers.current.get(id)
        if (t) clearTimeout(t)
        pending.current.delete(id)
        timers.current.delete(id)
        void writeRowRef.current?.(id, patch)
      }
    }
    return registerFlusher(flush)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const ws = Math.min(win.s, layout.total)
  const we = Math.min(Math.max(win.e, ws), layout.total)

  /** 缩略对照条：当前窗口落在哪些章号上（含组头占位，按扁平行号折算） */
  const visibleRange = useMemo(() => {
    let acc = 0
    let first: number | null = null
    let last: number | null = null
    for (const g of shownGroups) {
      acc++
      for (const c of g.chapters) {
        if (acc >= ws && acc < we) {
          if (first == null) first = c.index
          last = c.index
        }
        acc++
      }
    }
    return { first, last }
  }, [shownGroups, ws, we])

  /** 卷分段刻度：按卷区间把全量章切成段，段宽按章数比例，与色块行对齐。
   *  必须在早退之前算——否则首屏 chapters 还是 undefined 时少这一个 hook，数据就绪后多出来，React #310 整页崩。 */
  const volumeSegments = useMemo(() => {
    const vols = volumes ?? []
    const claimed = new Set<ID>()
    const segs: { label: string; from: number; to: number; count: number }[] = []
    for (const v of [...vols].sort((a, b) => volumeSortKey(a) - volumeSortKey(b))) {
      const r = chapterRange(v)
      if (!r) continue
      const chs = sorted.filter((c) => c.index >= r.from && c.index <= r.to)
      if (!chs.length) continue
      chs.forEach((c) => claimed.add(c.id!))
      segs.push({ label: volumeLabel(v), from: chs[0].index, to: chs[chs.length - 1].index, count: chs.length })
    }
    const rest = sorted.filter((c) => !claimed.has(c.id!))
    if (rest.length) segs.push({ label: '未分卷', from: rest[0].index, to: rest[rest.length - 1].index, count: rest.length })
    return segs
  }, [sorted, volumes])

  const topH = layout.tops[ws] ?? 0
  const botH = Math.max(0, layout.height - (layout.tops[we] ?? 0))

  /** 章号 → 扁平行号（含卷首分段行）。跳章、回车下移都要先知道它排第几 */
  const slotOf = (index: number) => {
    let acc = 0
    for (const g of shownGroups) {
      acc++
      const ci = g.chapters.findIndex((c) => c.index === index)
      if (ci >= 0) return acc + ci
      acc += g.chapters.length
    }
    return -1
  }

  const onTableScroll = (el: HTMLDivElement) => {
    const top = el.scrollTop
    const bottom = top + el.clientHeight
    let lo = 0
    let hi = layout.total
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (layout.tops[mid + 1] <= top) lo = mid + 1
      else hi = mid
    }
    let end = lo
    while (end < layout.total && layout.tops[end] < bottom + rowH * 6) end++
    const s = Math.max(0, lo - 6)
    setWin((w) => (w.s === s && w.e === end ? w : { s, e: end }))
  }

  if (!chapters || !characters || !volumes) return <PageSkeleton stats={4} main="h-64" rows={3} />

  /** 第一处「有细纲但还没有正文」的章 —— 每天开工真正要点的那一下 */
  /** 空态范例：按本书粗选题材模板，只作填写粒度参照，不写库 */
  const tpl = pickChapterTemplate(project?.genreGroup, project?.subGenres ?? [])

  const nextDraft = sorted.find((c) => !(c.content ?? '').trim())

  /** 时间线倒流：本章故事天早于前面最近一章的故事天（口径对齐校验页 checks.ts） */
  const isBackward = (row: ChapterRow): boolean => {
    if (row.storyDay == null) return false
    const idx = sorted.findIndex((c) => c.id === row.id)
    for (let i = idx - 1; i >= 0; i--) {
      const prev = sorted[i].storyDay
      if (prev != null) return row.storyDay < prev
    }
    return false
  }

  const jumpTo = (index: number) => {
    const slot = slotOf(index)
    if (slot < 0) return
    // 跳过去的章可能不在节奏带当前这一段，先把带翻到那一段
    const ord = sorted.findIndex((c) => c.index === index)
    if (ord >= 0) setStripPage(Math.floor(ord / STRIP_MAX))
    // 目标行可能还没挂到 DOM 上：先把窗口挪过去，等它渲染出来再滚
    setWin({ s: Math.max(0, slot - 10), e: slot + 10 })
    setFlash(index)
    window.setTimeout(() => setFlash((f) => (f === index ? null : f)), 1500)
    requestAnimationFrame(() =>
      document.getElementById(`ch-${index}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }),
    )
  }

  const addChapter = async () => {
    if (!canEdit) return
    if (adding) return
    setAdding(true)
    try {
      // 章号必须进事务重查：sorted 是内存快照，两个窗口 / 双击同时点「新增章节」会拿到同一个
      // index，之后 ?index= 指向、卷章统计、目录顺序全乱，而且没有任何报错。
      const { index: next, id: newId } = await db.transaction('rw', db.chapters, async () => {
        const rows = await db.chapters.where('projectId').equals(projectId).toArray()
        const next = rows.reduce((m, c) => (c.index > m ? c.index : m), 0) + 1
        const id = await db.chapters.add({
          projectId,
          index: next,
          title: '',
          goal: '',
          conflict: '',
          hookType: '',
          pleasureType: '',
          characterIds: [],
          tags: [],
          sideLine: '',
          viewpoint: '',
          wordTarget: chapterWordsFallback(project?.chapterWords ?? 0),
          content: '',
          status: 'draft',
          storyDay: null,
          createdAt: now(),
          updatedAt: now(),
        } as ChapterRow)
        return { index: next, id }
      })

      if (newId != null) pushUndoEntry(`新增第 ${next} 章`, [{ op: 'delete', ids: [newId] }])

      // 新行要等 liveQuery 推上来才算数：记下它，total 一变就把窗口落到末尾并聚焦（见下）
      tailRef.current = next
    } finally {
      setAdding(false)
    }
  }

  /** 一条空白章的默认值；章号由落库 / 重排统一分配 */
  const blankRow = (): ChapterRow => ({
    projectId,
    index: 0,
    title: '',
    goal: '',
    conflict: '',
    hookType: '',
    pleasureType: '',
    characterIds: [],
    tags: [],
    sideLine: '',
    viewpoint: '',
    wordTarget: chapterWordsFallback(project?.chapterWords ?? 0),
    content: '',
    status: 'draft',
    storyDay: null,
    createdAt: now(),
    updatedAt: now(),
  })

  /** 在指定章之后插入一空章；插入后重排章号，后续章号顺延 */
  const insertAfter = async (srcId: ID) => {
    if (!canEdit) return
    try {
      const newId = await db.chapters.add(blankRow())
      const oldOrdered = sorted.map((c) => c.id!)
      const ordered = oldOrdered.slice()
      const pos = ordered.indexOf(srcId)
      if (pos >= 0) ordered.splice(pos + 1, 0, newId)
      else ordered.push(newId)
      await reorderChapters(projectId, ordered)
      const src = sorted.find((c) => c.id === srcId)
      // 插入时 reorderChapters 把后续章号顺延了，撤销要按顺序重排回去，否则留下章号空洞
      pushUndoEntry(`插入第 ${src?.index ?? '?'} 章后`, [
        { op: 'delete', ids: [newId] },
        { op: 'reorder', ordered: oldOrdered },
      ])
    } catch (e) {
      noteError(e, 'chapter-insert')
    }
  }

  /** 克隆一章：细纲字段复制、正文留空，插到源章之后 */
  const cloneChapter = async (src: ChapterRow) => {
    if (!canEdit) return
    try {
      const copy: ChapterRow = {
        ...blankRow(),
        title: `${src.title || '未命名'} 副本`,
        goal: src.goal ?? '',
        conflict: src.conflict ?? '',
        hookType: src.hookType ?? '',
        pleasureType: src.pleasureType ?? '',
        characterIds: [...(src.characterIds ?? [])],
        tags: [...(src.tags ?? [])],
        sideLine: src.sideLine ?? '',
        viewpoint: src.viewpoint ?? '',
        wordTarget: src.wordTarget || chapterWordsFallback(project?.chapterWords ?? 0),
        storyDay: src.storyDay ?? null,
      }
      const newId = await db.chapters.add(copy)
      const oldOrdered = sorted.map((c) => c.id!)
      const ordered = oldOrdered.slice()
      const pos = ordered.indexOf(src.id!)
      if (pos >= 0) ordered.splice(pos + 1, 0, newId)
      else ordered.push(newId)
      await reorderChapters(projectId, ordered)
      // 同 insertAfter：撤销要恢复插入前章号，避免空洞
      pushUndoEntry(`克隆第 ${src.index} 章`, [
        { op: 'delete', ids: [newId] },
        { op: 'reorder', ordered: oldOrdered },
      ])
      toast(`已克隆到第 ${src.index} 章之后`)
    } catch (e) {
      noteError(e, 'chapter-clone')
    }
  }

  /**
   * 末尾批量插入 n 章（追加，不打乱既有章号）。
   * 章号必须在事务里连续分配：blankRow().index=0 直接写会让新章全挤在第 0 章。
   * 事务保证「要么全插、要么全不插」，任何一步失败都抛给调用方提示，绝不假报成功。
   */
  const insertMany = async (n: number): Promise<void> => {
    if (!canEdit || n <= 0) throw new Error('bad insert count or read-only')
    const { ids, lastIndex } = await db.transaction('rw', db.chapters, async () => {
      const rows = await db.chapters.where('projectId').equals(projectId).toArray()
      let next = rows.reduce((m, c) => (c.index > m ? c.index : m), 0)
      const created: ID[] = []
      for (let i = 0; i < n; i++) {
        created.push(await db.chapters.add({ ...blankRow(), index: ++next } as ChapterRow))
      }
      return { ids: created, lastIndex: next }
    })
    // 追加到末尾不挪动既有章号，撤销只需删掉这批新章，无需重排
    pushUndoEntry(`批量插入 ${n} 章`, [{ op: 'delete', ids }])
    tailRef.current = lastIndex
  }

  /** 批量插入数量：整数 1–50，其余值不允许确认 */
  const insertNNum = Math.floor(Number(insertN))
  const insertNValid = Number.isFinite(insertNNum) && insertNNum >= 1 && insertNNum <= 50

  /** 真正落库：先比对库里那行的更新时间，别处刚改过就停下提示，不静默覆盖 */
  const writeRow = async (id: ID, rawPatch: Partial<ChapterRow>) => {
    if (!canEdit) return
    // 入库前整数化 + 非负校验：脏天数 / 脏字数不落库
    const patch: Partial<ChapterRow> = { ...rawPatch }
    if ('storyDay' in patch) patch.storyDay = safeStoryDay(patch.storyDay)
    if ('wordTarget' in patch) {
      patch.wordTarget = safeWordTarget(patch.wordTarget, chapterWordsFallback(project?.chapterWords ?? 0))
    }
    try {
      const row = await db.chapters.get(id)
      if (!row) return
      const snap = sorted.find((c) => c.id === id)
      if (snap && row.updatedAt > (snap.updatedAt ?? 0)) {
        toast('这一章刚在别处被改过，你的改动没有覆盖它', 'error')
        return
      }
      await db.chapters.update(id, { ...patch, updatedAt: Date.now() })
    } catch (e) {
      noteError(e, 'chapter-save')
      toast('保存失败，改动还没写进本机；再试一次', 'error')
    }
  }
  // 每次渲染都把最新闭包交给 flusher：它只在挂载时注册一次，绝不能捕获首屏骨架态的作用域
  writeRowRef.current = writeRow

  const save = (id: ID, patch: Partial<ChapterRow>) => {
    if (!canEdit) return
    // 同一格连改先合并进缓冲区，20ms 防抖落库；关页 / 切走由 flusher 强制刷出去
    const merged = { ...(pending.current.get(id) ?? {}), ...patch }
    pending.current.set(id, merged)
    const old = timers.current.get(id)
    if (old) clearTimeout(old)
    timers.current.set(id, setTimeout(() => {
      pending.current.delete(id)
      timers.current.delete(id)
      void writeRow(id, merged)
    }, 20))
  }

  /** 已选 ∩ 当前可见：批量改不动被筛掉的章，也不留已被删章的残留 id */
  const selectedVisible = visible.filter((c) => selected.has(c.id!))
  const allVisibleSelected = visible.length > 0 && selectedVisible.length === visible.length

  const toggleSelect = (id: ID) => {
    setSelected((prev) => {
      const n = new Set(prev)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  }

  const toggleSelectAll = () => {
    setSelected((prev) => {
      const n = new Set(prev)
      for (const c of visible) {
        if (allVisibleSelected) n.delete(c.id!)
        else n.add(c.id!)
      }
      return n
    })
  }

  /** 批量改一类字段：事务内逐行比对更新时间，别处刚改过的章跳过不覆盖 */
  const applyBatch = async () => {
    if (!canEdit || selectedVisible.length === 0) return
    const patch = buildBatchPatch(
      { hook: bHook, pleasure: bPleasure, status: bStatus, wordTarget: bWordTarget },
      chapterWordsFallback(project?.chapterWords ?? 0),
    )
    if (Object.keys(patch).length === 0) {
      toast('先选一项要改的字段', 'error')
      return
    }
    // 操作前快照：撤销时把这几章的钩爽 / 状态 / 目标字数写回旧值
    const before = selectedVisible
      .map((r) => sorted.find((c) => c.id === r.id))
      .filter((c): c is ChapterRow => !!c)
    try {
      await db.transaction('rw', db.chapters, async () => {
        for (const row of selectedVisible) {
          cancelPending(row.id!)
          const fresh = await db.chapters.get(row.id!)
          if (!fresh) continue
          const snap = sorted.find((c) => c.id === row.id)
          if (snap && fresh.updatedAt > (snap.updatedAt ?? 0)) continue
          await db.chapters.update(row.id!, { ...patch, updatedAt: Date.now() })
        }
      })
      pushUndoEntry(`批量更新 ${before.length} 章`, [{
        op: 'restore',
        rows: before
          .filter((old) => old.id != null)
          .map((old) => ({
            id: old.id!,
            patch: {
              hookType: old.hookType ?? '',
              pleasureType: old.pleasureType ?? '',
              status: old.status,
              wordTarget: old.wordTarget ?? 0,
            },
            beforeUpdatedAt: old.updatedAt,
          })),
      }])
      /* 有人正在正文页写这几章：字段照改（钩子 / 爽点 / 状态 / 目标都不是正文），
         但要在提示里说清，别让作者以为「没人动过」。 */
      const me = safeGet('nf:sync-user') ?? ''
      const busy = othersIn(
        projectId,
        selectedVisible.map((r) => r.id!).filter((id) => !!id),
        me,
      )
      toast(
        busy.length
          ? `已批量更新 ${selectedVisible.length} 章（其中 ${busy.length} 章有人在写，正文没动）`
          : `已批量更新 ${selectedVisible.length} 章`,
      )
      setSelected(new Set())
      setBHook(EMPTY_BATCH_FORM.hook)
      setBPleasure(EMPTY_BATCH_FORM.pleasure)
      setBStatus(EMPTY_BATCH_FORM.status)
      setBWordTarget(EMPTY_BATCH_FORM.wordTarget)
    } catch (e) {
      noteError(e, 'chapter-batch')
      toast('批量保存失败，改动没写进本机；再试一次', 'error')
    }
  }

  const move = async (fromId: number | null, toId: number) => {
    if (!canEdit) return
    if (fromId == null || fromId === toId) return
    const list = [...sorted]
    const from = list.findIndex((c) => c.id === fromId)
    const to = list.findIndex((c) => c.id === toId)
    if (from < 0 || to < 0) return
    const oldOrdered = sorted.map((c) => c.id!)
    const [moved] = list.splice(from, 1)
    list.splice(to, 0, moved)
    // 章号是全库的锚（卷区间、伏笔埋/收、追读表、人物与名词首章都按它引用），
    // 重排不是「改一章的序号」，是把整套引用一起搬 —— 交给 renumber 在同一个事务里做。
    const res = await reorderChapters(projectId, list.map((c) => c.id!))
    res.warnings.forEach((w) => toast(w, 'error'))
    pushUndoEntry('移动章节', [{ op: 'reorder', ordered: oldOrdered }])
  }

  /**
   * 跨卷移动：把本章挪到目标卷的卷尾（章号顺序重排，引用由 renumber 事务一起搬）。
   * 章节归属卷由章号区间推断，没有独立卷字段；目标卷未设区间则提示，不动顺序。
   */
  const moveToVolume = async (chId: ID, volId: ID) => {
    if (!canEdit) return
    const vol = (volumes ?? []).find((v) => v.id === volId)
    if (!vol) return
    const r = chapterRange(vol)
    if (!r) {
      toast('该卷还没设章号区间，先在卷管理里填区间', 'error')
      return
    }
    const oldOrdered = sorted.map((c) => c.id!)
    const ordered = oldOrdered.slice()
    const pos = ordered.indexOf(chId)
    if (pos < 0) return
    ordered.splice(pos, 1)
    const volChs = sorted.filter((c) => c.index >= r.from && c.index <= r.to)
    if (volChs.length) {
      const tailId = volChs[volChs.length - 1].id!
      ordered.splice(ordered.indexOf(tailId) + 1, 0, chId)
    } else {
      ordered.push(chId)
    }
    const res = await reorderChapters(projectId, ordered)
    res.warnings.forEach((w) => toast(w, 'error'))
    pushUndoEntry(`移到「${volumeLabel(vol)}」`, [{ op: 'reorder', ordered: oldOrdered }])
    toast(`已移到「${volumeLabel(vol)}」`)
  }

  /** 上/下移：按全量顺序走，搜索过滤时也不会跳错 */
  const moveBy = (id: number, delta: -1 | 1) => {
    const i = indexById.get(id)
    if (i == null) return
    const j = i + delta
    if (j < 0 || j >= sorted.length) return
    move(id, sorted[j].id!)
  }

  /** 结束手势拖拽：摘监听、清空悬停高亮 */
  const endDrag = () => {
    dragCleanup.current?.()
    dragCleanup.current = null
    dragId.current = null
    dragOverIdRef.current = null
    setDragOverId(null)
  }

  /**
   * 指针事件手势拖拽：鼠标和触屏走同一套（HTML5 DnD 在触屏不可靠）。
   * 按住手柄 → 移动经过哪章就高亮哪章 → 松手落到目标章。搜索 / 只读态不启动。
   */
  const startDrag = (e: ReactPointerEvent<HTMLElement>, id: ID) => {
    if (readOnly || kw) return
    e.preventDefault()
    dragId.current = id
    const onMove = (ev: PointerEvent) => {
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-ch]')
      const ch = el?.getAttribute('data-ch')
      const target = ch == null ? undefined : sorted.find((c) => c.index === Number(ch))
      dragOverIdRef.current = target?.id ?? null
      setDragOverId(target?.id ?? null)
    }
    const onUp = () => {
      const over = dragOverIdRef.current
      if (dragId.current != null && over != null && over !== dragId.current) {
        void move(dragId.current, over)
      }
      endDrag()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    dragCleanup.current = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }

  /** 大编辑弹层：长目标/冲突在表格行内只占一行，点开在弹层里完整写 */
  const editorChapter = editorId == null ? undefined : chapters.find((c) => c.id === editorId)

  const openEditor = (row: ChapterRow) => {
    setEditorId(row.id!)
    setDraftGoal(row.goal ?? '')
    setDraftConflict(row.conflict ?? '')
    setMatOpen(false)
  }

  const saveEditor = () => {
    if (editorId == null) return
    save(editorId, { goal: draftGoal, conflict: draftConflict })
    setEditorId(null)
  }

  /** 细纲弹窗取素材：落到「正在编辑的那个字段」的光标处，插完把光标放到块末尾，接着往下写 */
  const insertIntoDraft = (block: string) => {
    const field = matField
    const el = field === 'goal' ? goalEl.current : confEl.current
    /* 光标直接读 DOM，不自己记：textarea 失焦后 selectionStart 还在原处，
       而记一遍再同步，在「点插入之前光标刚挪过」时容易慢一格，插错位置 */
    const at = el ? el.selectionStart : 0
    const r = insertAt(field === 'goal' ? draftGoal : draftConflict, at, block)
    if (field === 'goal') setDraftGoal(r.text)
    else setDraftConflict(r.text)
    // 等这一帧的受控值落到 DOM 上，再把光标还给作者
    requestAnimationFrame(() => {
      if (!el) return
      el.focus()
      el.setSelectionRange(r.caret, r.caret)
    })
  }

  // —— P3-1 细纲历史版本 ——
  /** 打开历史抽屉：先把当前状态留一版兜底，再列出历史。只读态也能看历史，但不能存/恢复 */
  const openPlanHistory = async (row: ChapterRow) => {
    setHistoryId(row.id!)
    setConfirmSnapId(null)
    if (!readOnly) {
      try {
        await ensureBaselineSnapshot(row, extractPlan(row))
      } catch (e) {
        noteError(e, 'plan-history-baseline')
      }
    }
    setPlanSnaps(await listPlanHistory(row.id!))
  }

  /** 手动存一版（抽屉里「存一版」按钮） */
  const savePlanVersion = async () => {
    if (historyId == null || readOnly) return
    const row = sorted.find((c) => c.id === historyId)
    if (!row) return
    try {
      await snapshotPlan(row, extractPlan(row), '手动留版')
      setPlanSnaps(await listPlanHistory(row.id!))
      toast('已存一版')
    } catch (e) {
      noteError(e, 'plan-history-save')
      toast('存版本失败，再试一次', 'error')
    }
  }

  /** 恢复某版细纲：先存当前版（点错可回退）+ 比对 updatedAt 挡别窗覆盖，再整组写回 */
  const restorePlanSnapshot = async (snap: SnapshotRow) => {
    if (historyId == null || readOnly || !snap.plan) return
    const row = sorted.find((c) => c.id === historyId)
    if (!row) return
    // 先把这一章还没落库的防抖补丁撤掉，否则 20ms 后旧草稿会把恢复结果盖回去
    cancelPending(historyId)
    try {
      const fresh = await db.chapters.get(historyId)
      // 别窗在这期间改过这一章：不覆盖，提示先处理冲突（与正文页恢复同口径）
      if (fresh && fresh.updatedAt > (row.updatedAt ?? 0)) {
        toast('这一章刚在别处被改过，先刷新再恢复', 'error')
        return
      }
      await snapshotPlan(row, extractPlan(row), '恢复前')
      const p: PlanSnapshotFields = snap.plan
      // 恢复是整章规划字段一起写；20ms 逐格防抖不适用于整组回退，直接落库
      await db.chapters.update(historyId, {
        title: p.title, goal: p.goal, conflict: p.conflict,
        hookType: p.hookType, pleasureType: p.pleasureType,
        characterIds: [...p.characterIds], wordTarget: p.wordTarget,
        status: p.status, storyDay: p.storyDay,
        tags: p.tags ?? [], sideLine: p.sideLine ?? '', viewpoint: p.viewpoint ?? '',
        updatedAt: Date.now(),
      } as Partial<ChapterRow>)
      setConfirmSnapId(null)
      setPlanSnaps(await listPlanHistory(historyId))
      setGridEpoch((e) => e + 1) // 让表格行重挂载，defaultValue 回填恢复后的字段
      toast('已恢复这一版细纲')
    } catch (e) {
      noteError(e, 'plan-history-restore')
      toast('恢复失败，再试一次', 'error')
    }
  }

  const runImport = async () => {
    if (!canEdit || !previewRows.length || importBusy) return
    // 覆盖是不可逆级别的操作：第一次点击只 arm，第二次才真写库
    if (importMode === 'replace' && !armReplace) {
      setArmReplace(true)
      return
    }
    setArmReplace(false)
    setImportBusy(true)
    // 覆盖导入会把旧章整批换掉，任何还没落库的单格补丁都必须先撤掉
    cancelAllPending()
    let added = 0
    let skipped = 0
    let oldRows: ChapterRow[] = []
    const backupTrashIds: ID[] = []
    const importedIds: ID[] = []
    try {
      await db.transaction('rw', db.chapters, db.trash, async () => {
        const rowsNow = await db.chapters.where('projectId').equals(projectId).toArray()
        const existing = new Set(rowsNow.map((c) => c.title.trim()))

        let rows = previewRows
        if (importMode === 'dedupe') {
          const kept: ImportRow[] = []
          for (const r of rows) {
            if (existing.has(r.title.trim())) skipped++
            else kept.push(r)
          }
          rows = kept
        }
        // 覆盖：旧章整行写进章节回收站（7 天可恢复），再清库从 1 编号写入。
        // 不直接 delete() 是为了留后悔药；引用锚点不会自动搬迁，提示里说清楚。
        if (importMode === 'replace') {
          oldRows = rowsNow
          for (const r of rowsNow) {
            const { id: _drop, ...snapshot } = r
            backupTrashIds.push(await db.trash.add({
              projectId,
              index: r.index,
              chapter: snapshot,
              deletedAt: Date.now(),
            }))
          }
          await db.chapters.where('projectId').equals(projectId).delete()
        }

        let next =
          importMode === 'replace' ? 1 : rowsNow.reduce((m, c) => (c.index > m ? c.index : m), 0) + 1
        const payload: ChapterRow[] = rows.map((r) => ({
          projectId,
          index: next++,
          title: r.title,
          goal: r.goal,
          conflict: r.conflict,
          hookType: r.hookType,
          pleasureType: r.pleasureType,
          characterIds: r.characterIds,
          wordTarget: r.wordTarget,
          content: '',
          status: 'draft',
          storyDay: null,
          createdAt: now(),
          updatedAt: now(),
        }))
        for (const row of payload) {
          const id = await db.chapters.add(row)
          if (id != null) importedIds.push(id)
        }
        added = payload.length
      })
      // 整批覆盖进撤销栈：删新章 + 原样写回旧章（含 id）+ 清掉导入前的留底
      if (importMode === 'replace' && oldRows.length) {
        pushUndoEntry(`覆盖导入前 ${oldRows.length} 章`, [{
          op: 'restoreBackup',
          rows: oldRows,
          deleteIds: importedIds,
          trashIds: backupTrashIds,
        }])
      }
      setImportText('')
      setImporting(false)
      setImportBusy(false)
      if (importMode === 'replace') toast(`已覆盖并导入 ${added} 章；旧章在回收站留了 7 天，引用锚点请核对`)
      else if (skipped > 0) toast(`导入 ${added} 章，按标题跳过 ${skipped} 条重复`)
      else toast(`已导入 ${added} 章`)
    } catch (err) {
      noteError(err, 'chapter-import')
      setImporting(false)
      setImportBusy(false)
      setArmReplace(false)
      toast('细纲导入失败，没写进本机；再试一次', 'error')
    }
  }

  /** 表格里按 Enter：先把这一格存进库，再跳到下一行的同一列。
      Tab 不拦 —— 浏览器本来就按 DOM 顺序走，每走一格触发一次 onBlur 保存。
      中间夹着卷段头（没有 input），得往下找到真正有输入框的那一行。 */
  const onGridKey = (e: GridKeyEvent<HTMLTableElement>) => {
    if (e.key !== 'Enter') return
    const el = e.target
    if (!(el instanceof HTMLInputElement)) return
    e.preventDefault()
    const td = el.closest('td')
    const tr = el.closest('tr')
    if (!td || !tr) return
    const col = Array.prototype.indexOf.call(tr.children, td)
    const rows = tr.parentElement ? Array.from(tr.parentElement.children) : []
    let nextInput: HTMLInputElement | null = null
    for (let i = rows.indexOf(tr) + 1; i < rows.length; i++) {
      const tdNext = (rows[i] as HTMLElement).children[col] as HTMLElement | undefined
      const inp = tdNext?.querySelector<HTMLInputElement>('input')
      if (inp) {
        nextInput = inp
        break
      }
    }
    el.blur() // 触发 onBlur 里的 save
    if (nextInput) {
      nextInput.focus()
      nextInput.select()
      return
    }
    // 已经是最后一章：回车直接续下一章；新行落库后由 tailRef 效果滚到末尾并聚焦首格
    const lastChapter = sorted[sorted.length - 1]
    if (lastChapter && lastChapter.index === Number(tr.dataset.ch ?? 0)) {
      void addChapter()
      return
    }
    // 走到窗口边界了：把窗口往前推一屏，再把焦点交给下一章同一列
    const cur = Number(tr.dataset.ch ?? 0)
    const slot = slotOf(cur)
    if (slot < 0) return
    setWin({ s: Math.max(0, slot - 20), e: slot + WIN })
    requestAnimationFrame(() => {
      const next = document.querySelector<HTMLInputElement>(
        `table tbody tr[data-ch="${cur + 1}"] td:nth-child(${col + 1}) input`,
      )
      next?.focus()
      next?.select()
    })
  }

  /** 节奏带 / 缩略条共用的色块配色：空白 / 钩爽都有 / 只有一样 / 两样都空。单一真源，避免两处漂移 */
  const stripInfo = (c: ChapterRow): { cls: string; blank: boolean } => {
    const hasHook = !!c.hookType
    const hasPle = !!c.pleasureType
    const blank =
      !(c.title ?? '').trim() && !(c.goal ?? '').trim() && !(c.conflict ?? '').trim() &&
      !hasHook && !hasPle && !(c.content ?? '').trim()
    return {
      blank,
      cls: blank
        ? 'bg-line'
        : hasHook && hasPle
          ? 'bg-brand'
          : hasHook || hasPle
            ? 'bg-brand/45'
            : 'bg-amber-400/70',
    }
  }

  /** 全局缩略条分桶：主表已窗口化，这里也别为万章建一万个按钮 */
  const OVERVIEW_MAX = 600
  const overviewStep = Math.max(1, Math.ceil(sorted.length / OVERVIEW_MAX))
  const overviewBuckets: Array<{ first: ChapterRow; last: ChapterRow; count: number; cls: string }> = []
  for (let i = 0; i < sorted.length; i += overviewStep) {
    const chunk = sorted.slice(i, Math.min(sorted.length, i + overviewStep))
    // 桶内取“最满”的一格颜色：空白 < 两样都空 < 只有一样 < 钩爽都有
    const rank = (s: string) => ({ 'bg-line': 0, 'bg-amber-400/70': 1, 'bg-brand/45': 2, 'bg-brand': 3 })[s] ?? 0
    const cls = chunk.reduce((best, c) => {
      const s = stripInfo(c).cls
      return rank(s) > rank(best) ? s : best
    }, 'bg-line')
    overviewBuckets.push({ first: chunk[0], last: chunk[chunk.length - 1], count: chunk.length, cls })
  }

  const stripPages = Math.max(1, Math.ceil(sorted.length / STRIP_MAX))
  const sp = Math.min(stripPage, stripPages - 1)
  const strip = sorted.slice(sp * STRIP_MAX, (sp + 1) * STRIP_MAX).map((c) => {
    const words = countWords(c.content)
    const target = c.wordTarget || 0
    const pct = target > 0 ? Math.min(1, words / target) : 0
    const { cls } = stripInfo(c)
    const level = alarmLevelByIndex.get(c.index)
    const done = isDone(c.status)
    return {
      id: c.id!,
      index: c.index,
      cls,
      level,
      done,
      pct,
      words,
      target,
      start: volumeStarts.has(c.index),
      title: `第 ${c.index} 章 · ${c.title || '未命名'} · 钩子 ${c.hookType || '无'} · 爽点 ${c.pleasureType || '无'}${done ? ' · 定稿' : ''} · 正文 ${words} 字${target > 0 ? ` / 目标 ${target}` : ''}${level === 'red' ? ' · 红警' : level === 'yellow' ? ' · 黄警' : ''}`,
    }
  })

  return (
    <div className="space-y-4">
      <PageHeader
        step="⑤"
        title="细纲"
        desc="一章一行。这一页是全系统价值最高的一页：节奏断了、人物丢了，这里先亮灯。表比屏幕宽，可以横向滑看右边的列。"
        actions={
          <>
            {readOnly && <Badge tone="warn">只读 · {role}</Badge>}
            {!readOnly && (
              <>
                {/* 第17项：页头只留一个主按钮。次级操作收进「更多」，按使用频率从高到低排 */}
                <Popover
                  align="right"
                  label="更多章节操作"
                  panelClassName="w-44 p-1"
                  trigger={({ open, toggle }) => (
                    <Btn onClick={toggle} aria-expanded={open} title="撤销、回收站、阈值、批量操作">
                      更多
                    </Btn>
                  )}
                >
                  {(close) => (
                    <div className="flex flex-col">
                      <button className="menu-item" disabled={undoCount === 0} onClick={() => { close(); void doUndo() }}>
                        ↩ 撤销{undoCount > 0 ? ` (${undoCount})` : ''}
                      </button>
                      <button className="menu-item" onClick={() => { close(); setShowCfg((v) => !v) }}>报警阈值</button>
                      <button className="menu-item" onClick={() => { close(); setImporting(true) }}>批量粘贴细纲</button>
                      <button className="menu-item" onClick={() => { close(); setInsertNOpen(true) }}>批量插 N 章</button>
                      <button className="menu-item" onClick={() => { close(); setShowTrash((v) => !v) }}>
                        回收站{trash.length ? ` (${trash.length})` : ''}
                      </button>
                    </div>
                  )}
                </Popover>
                <Btn variant="primary" onClick={addChapter} disabled={adding}>
                  + 新增章节
                </Btn>
              </>
            )}
          </>
        }
      />

      <DirectionRuler projectId={projectId} note="每章的钩子/爽点尽量贴着这条主线" />

      <ChapterStats
        count={sorted.length}
        doneCount={doneCount}
        targetSum={targetSum}
        targetAvg={targetAvg}
        coverPct={coverPct}
        totalWords={totalWords}
        reds={reds}
        yellowCount={alarms.length - reds}
      />

      {sorted.length > 0 && (
        <Section
          title="节奏带"
          desc="一格一章。实色 = 钩爽都有；浅色 = 只有一样；土黄 = 两样都空；灰 = 空白。顶部白条 = 定稿，红框 / 黄条 = 报警，底部暗条 = 已写字数进度。点一格跳过去。"
          actions={
            nextDraft ? (
              <Btn variant="outline" onClick={() => navigate(`/manuscript?index=${nextDraft.index}`)}>
                写第 {nextDraft.index} 章 →
              </Btn>
            ) : undefined
          }
        >
          {/* 第21项：颜色配文字图例，首次使用高亮一次，不看文档也能读懂节奏带 */}
          <div
            className={`mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-2 py-1.5 text-small ${
              legendSeen ? 'text-ink-soft/85' : 'bg-brand/8 text-ink ring-1 ring-brand/25'
            }`}
          >
            <span className="font-medium">图例</span>
            <span className="inline-flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 rounded-[1px] bg-brand" />钩爽都有</span>
            <span className="inline-flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 rounded-[1px] bg-brand/45" />只有一样</span>
            <span className="inline-flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 rounded-[1px] bg-amber-400/70" />两样都空</span>
            <span className="inline-flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 rounded-[1px] bg-line" />空白章</span>
            <span className="inline-flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 rounded-[1px] bg-ink" />顶部白条=定稿 · 红框/黄条=报警</span>
            {!legendSeen && (
              <button
                className="ml-auto rounded-md px-1.5 py-0.5 text-brand hover:bg-brand/8"
                onClick={() => { setLegendSeen(true); safeSet('nf:rhythm-legend', '1') }}
              >
                知道了
              </button>
            )}
          </div>
          <div className="flex h-7 items-stretch justify-start gap-[2px]">
            {strip.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => jumpTo(s.index)}
                title={s.title}
                aria-label={s.title}
                className={`relative min-w-[3px] flex-1 overflow-hidden rounded-[1px] ${sorted.length > 12 ? 'max-w-[32px] ' : ''}${s.cls} ${
                  s.start ? 'border-l-2 border-surface' : ''
                } ${s.level === 'red' ? 'ring-1 ring-inset ring-danger-dot' : ''} ${
                  s.level === 'yellow' ? 'border-b-2 border-b-warn-dot' : ''
                } transition-[opacity,box-shadow] hover:opacity-70 focus-visible:ring-1 focus-visible:ring-ink/40 ${
                  flash === s.index ? 'ring-1 ring-ink/40' : ''
                }`}
              >
                {s.done && <span className="absolute inset-x-0 top-0 h-[2px] bg-surface/80" />}
                {s.target > 0 && (
                  <span
                    className="absolute inset-x-0 bottom-0 bg-ink/15"
                    style={{ height: `${Math.round(s.pct * 100)}%` }}
                  />
                )}
              </button>
            ))}
          </div>
          {volumeSegments.length > 0 && (
            <div className="mt-1 flex h-4 items-stretch gap-[2px] text-micro text-ink-soft">
              {volumeSegments.map((seg, i) => (
                <div
                  key={i}
                  className="flex min-w-0 items-center truncate border-l border-line/60 px-1"
                  style={{ flexGrow: seg.count, flexBasis: 0 }}
                  title={`${seg.label} · 第 ${seg.from}–${seg.to} 章（${seg.count} 章）`}
                >
                  <span className="truncate">{seg.label} · {seg.from}–{seg.to}</span>
                </div>
              ))}
            </div>
          )}
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-small text-ink-soft/85">
            <span className="flex items-center gap-1">
              <i className="inline-block h-2 w-2 rounded-[1px] bg-brand" />
              钩 + 爽
            </span>
            <span className="flex items-center gap-1">
              <i className="inline-block h-2 w-2 rounded-[1px] bg-brand/45" />
              只有一样
            </span>
            <span className="flex items-center gap-1">
              <i className="inline-block h-2 w-2 rounded-[1px] bg-amber-400/70" />
              两样都空
            </span>
            <span className="flex items-center gap-1">
              <i className="inline-block h-2 w-2 rounded-[1px] bg-line" />
              空白行
            </span>
            <span className="flex items-center gap-1">
              <i className="inline-block h-2 w-2 rounded-[1px] border-t-2 border-t-surface bg-brand/45" />
              顶部白条 = 定稿
            </span>
            <span className="flex items-center gap-1">
              <i className="inline-block h-2 w-2 rounded-[1px] ring-1 ring-inset ring-danger-dot" />
              红框 = 红警
            </span>
            <span className="flex items-center gap-1">
              <i className="inline-block h-2 w-2 rounded-[1px] border-b-2 border-b-warn-dot bg-brand/45" />
              黄条 = 黄警
            </span>
            <span className="flex items-center gap-1">
              <i className="inline-block h-2 w-2 rounded-[1px] bg-brand/45" />
              底部暗条 = 已写字数进度
            </span>
            {hasRanges && <span className="text-ink-soft/85">竖白缝 = 换卷</span>}
            {sorted.length > STRIP_MAX && (
              <span className="flex items-center gap-2 text-warn-ink-soft">
                <button type="button" onClick={() => setStripPage(Math.max(0, sp - 1))} disabled={sp === 0} className="underline-offset-2 hover:underline disabled:opacity-40">
                  往前一段
                </button>
                <span className="tabular-nums text-ink-soft">
                  第 {sorted[sp * STRIP_MAX].index}–{sorted[Math.min(sorted.length, (sp + 1) * STRIP_MAX) - 1].index} 章 / 共 {sorted.length} 章
                </span>
                <button type="button" onClick={() => setStripPage(sp + 1)} disabled={sp >= stripPages - 1} className="underline-offset-2 hover:underline disabled:opacity-40">
                  往后一段
                </button>
              </span>
            )}
          </div>
        </Section>
      )}

      {showCfg && (
        <Section
          title="报警阈值"
          desc="生效优先级：默认 → 全局 → 本书覆盖。改完立即生效；「恢复默认」只清本书覆盖，不碰全局。"
          actions={
            !readOnly ? (
              <Btn variant="ghost" onClick={() => void resetProjectAlarms()} disabled={!hasBookAlarm}>
                恢复默认
              </Btn>
            ) : undefined
          }
        >
          <div className="grid gap-4 grid-cols-4">
            {[
              { key: 'noPleasure' as const, label: '连续 N 章无爽点 → 红', raw: true },
              { key: 'noHook' as const, label: '连续 N 章无钩子 → 红', raw: true },
              { key: 'charGap' as const, label: '人物消失 N 章 → 黄', raw: true },
              { key: 'wordDeviation' as const, label: '字数偏离目标 ±%', raw: false },
            ].map((f) => (
              <label key={f.key} className="block">
                <span className="mb-1 block text-small text-ink-soft">{f.label}</span>
                <Input
                  type="number"
                  min={1}
                  disabled={readOnly}
                  value={f.raw ? alarmsCfg[f.key] : Math.round(alarmsCfg.wordDeviation * 100)}
                  onChange={(e) =>
                    void patchProjectAlarms(
                      f.raw
                        ? { [f.key]: Number(e.target.value) || 1 }
                        : { wordDeviation: (Number(e.target.value) || 1) / 100 },
                    )
                  }
                />
                <span className="mt-1 block text-micro text-ink-soft/85">{alarmSourceLabel(f.key)}</span>
              </label>
            ))}
          </div>
        </Section>
      )}

      {importing && (
        <Section
          title="批量粘贴细纲"
          desc="每行一章，用 |、｜、丨 或 Tab 分隔：标题 | 本章目标 | 核心冲突 | 钩子类型 | 爽点类型 | 出场人物（逗号 / 顿号分隔）| 目标字数。列可留空。"
          actions={
            <div className="flex gap-2">
              <Btn variant="ghost" onClick={() => { setImporting(false); setArmReplace(false) }}>
                取消
              </Btn>
              <Btn
                variant={importMode === 'replace' && armReplace ? 'danger' : 'primary'}
                onClick={runImport}
                disabled={importBusy || previewRows.length === 0}
              >
                {importMode === 'replace' && armReplace ? '再点一次确认覆盖导入' : '导入'}
              </Btn>
            </div>
          }
        >
          <Textarea
            rows={8}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder={'报修单上的名字|确立规则|陈默 vs 第一张报修单|危机|揭秘|陈默|2000\n721 户没有人|抛出核心谜团|陈默 vs 物业经理|悬念|揭秘|陈默,林岚|2000'}
            className="font-mono text-small"
          />

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-small text-ink-soft">导入方式</span>
            {(
              [
                ['append', '追加到末尾'],
                ['dedupe', '按标题去重'],
                ['replace', '覆盖现有章'],
              ] as const
            ).map(([mode, label]) => (
              <Btn
                key={mode}
                variant={importMode === mode ? 'primary' : 'ghost'}
                onClick={() => { setImportMode(mode); setArmReplace(false) }}
              >
                {label}
              </Btn>
            ))}
          </div>
          {importMode === 'replace' && (
            <p className="mt-2 text-small text-red-600">
              覆盖会把本书现有细纲章整批移入回收站（7 天可恢复）再从第 1 章写入；需连点两次导入键确认。伏笔 / 追读等按章号锚定的引用不会自动搬迁，恢复旧章时章号可能顺延。
            </p>
          )}

          {previewRows.length > 0 && (
            <div className="mt-3">
              <div className="text-small text-ink-soft">
                解析出 {previewRows.length} 章
                {previewRows.some((r) => r.issues.length) &&
                  `，其中 ${previewRows.filter((r) => r.issues.length).length} 行有提示（见右侧标注）`}
              </div>
              <TableBox minWidth={720} className="mt-2 rounded-lg border border-line">
                <THead>
                  <Tr>
                    <Th>标题</Th>
                    <Th>目标</Th>
                    <Th>冲突</Th>
                    <Th>钩子</Th>
                    <Th>爽点</Th>
                    <Th>人物</Th>
                    <Th className="text-right">字数</Th>
                    <Th>提示</Th>
                  </Tr>
                </THead>
                <tbody>
                  {previewRows.map((r, i) => (
                    <Tr key={i}>
                      <Td>{r.title || <span className="text-ink-soft">空标题</span>}</Td>
                      <Td className="text-ink-soft">{r.goal}</Td>
                      <Td className="text-ink-soft">{r.conflict}</Td>
                      <Td>{r.hookType || '—'}</Td>
                      <Td>{r.pleasureType || '—'}</Td>
                      <Td>
                        {r.characterIds
                          .map((id) => characters?.find((c) => c.id === id)?.name)
                          .filter(Boolean)
                          .join('、')}
                        {r.unmatchedNames.map((n) => (
                          <span key={n} className="ml-1 text-danger-ink">{n}?</span>
                        ))}
                      </Td>
                      <Td className="text-right">{r.wordTarget}</Td>
                      <Td>
                        {r.issues.map((iss, j) => (
                          <span key={j} className="block text-warn-ink">{iss}</span>
                        ))}
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </TableBox>
            </div>
          )}
        </Section>
      )}

      {showTrash && (
        <TrashPanel
          trash={trash}
          readOnly={readOnly}
          onRestore={async (id) => {
            const at = await restoreChapter(id)
            if (at != null) {
              setShowTrash(false)
              navigate(`/manuscript?index=${at}`)
            }
            return at
          }}
          onPurge={(id) => purgeTrash(id)}
        />
      )}

      {insertNOpen && (
        <Dialog onClose={() => setInsertNOpen(false)} label="批量插入章节">
          <div className="w-[min(92vw,380px)] rounded-2xl border border-line bg-surface p-5 shadow-[var(--shadow-card)]">
            <div className="text-base font-semibold text-ink">末尾批量插入章节</div>
            <p className="mt-1 text-small leading-relaxed text-ink-soft">在现有章末尾追加 N 条空白章，不打乱既有章号。</p>
            <div className="mt-4 flex items-center gap-2">
              <label className="shrink-0 text-small text-ink-soft">数量</label>
              <Input
                type="number"
                min={1}
                max={50}
                value={insertN}
                onChange={(e) => setInsertN(e.target.value)}
                aria-label="插入章节数量"
                className="h-8 w-24"
              />
              <span className="text-small text-ink-soft">章（1–50）</span>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <Btn variant="ghost" onClick={() => setInsertNOpen(false)}>
                取消
              </Btn>
              <Btn
                variant="primary"
                disabled={!insertNValid}
                onClick={async () => {
                  try {
                    await insertMany(insertNNum)
                    setInsertNOpen(false)
                    toast(`已插入 ${insertNNum} 章`)
                  } catch (e) {
                    noteError(e, 'chapter-insert-many')
                    toast('插入失败，没写进本机；再试一次', 'error')
                  }
                }}
              >
                插入
              </Btn>
            </div>
          </div>
        </Dialog>
      )}

      {saveOpen && (
        <Dialog onClose={() => setSaveOpen(false)} label="保存常用视图">
          <div className="w-[min(92vw,380px)] rounded-2xl border border-line bg-surface p-5 shadow-[var(--shadow-card)]">
            <div className="text-base font-semibold text-ink">保存当前筛选组合</div>
            <p className="mt-1 text-small leading-relaxed text-ink-soft">
              把现在的检索词和七组筛选存成视图，下次一键切回；同名会覆盖更新。
            </p>
            <div className="mt-4">
              <label className="mb-1.5 block text-small text-ink-soft">视图名称</label>
              <Input
                value={viewName}
                onChange={(e) => setViewName(e.target.value)}
                placeholder="如：缺钩子 · 第二卷"
                aria-label="视图名称"
                maxLength={24}
                className="h-8 w-full"
                autoFocus
                onKeyDown={(e) => { if (e.key === 'Enter' && viewName.trim()) commitSaveView() }}
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <Btn variant="ghost" onClick={() => setSaveOpen(false)}>
                取消
              </Btn>
              <Btn variant="primary" disabled={!viewName.trim()} onClick={commitSaveView}>
                保存
              </Btn>
            </div>
          </div>
        </Dialog>
      )}

      {editorChapter && (
        <Dialog onClose={() => setEditorId(null)} label={`第 ${editorChapter.index} 章 细纲编辑`}>
          <div className="max-h-[calc(100vh-2rem)] w-[min(94vw,560px)] overflow-y-auto rounded-2xl border border-line bg-surface p-5 shadow-[var(--shadow-card)]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-base font-semibold text-ink">
                  第 {editorChapter.index} 章 · {editorChapter.title || '未命名'}
                </div>
                <p className="mt-1 text-small leading-relaxed text-ink-soft">目标和冲突在这里完整写；改完保存回到表格。</p>
              </div>
              <button
                onClick={() => setEditorId(null)}
                aria-label="关闭编辑"
                className="shrink-0 rounded-lg border border-line px-2 py-1 text-small text-ink-soft hover:bg-paper-deep"
              >
                ✕
              </button>
            </div>
            <div className="mt-4 space-y-4">
              <div>
                <div className="mb-1.5 text-small font-medium text-ink-soft">本章目标</div>
                <Textarea
                  grow
                  rows={3}
                  value={draftGoal}
                  onChange={(e) => {
                    setDraftGoal(e.target.value)
                  }}
                  placeholder="这一章主角要做什么"
                  aria-label="本章目标"
                  onFocus={(e) => { goalEl.current = e.currentTarget; setMatField('goal') }}
                />
              </div>
              <div>
                <div className="mb-1.5 text-small font-medium text-ink-soft">核心冲突</div>
                <Textarea
                  grow
                  rows={3}
                  value={draftConflict}
                  onChange={(e) => {
                    setDraftConflict(e.target.value)
                  }}
                  placeholder="谁和谁、卡在哪"
                  aria-label="核心冲突"
                  onFocus={(e) => { confEl.current = e.currentTarget; setMatField('conflict') }}
                />
              </div>
            </div>
            {/* U-2：写目标的时候顺手能看见「这一章已经提到谁、该提到谁」 */}
            <ChapterSettingBrief
              projectId={projectId}
              chapterId={editorChapter.id!}
              chapterIndex={editorChapter.index}
              volumes={volumes ?? []}
            />
            {/* 取素材：细纲最常缺的就是具体桥段，搜到就插，省一次切页复制 */}
            <div className="mt-4 rounded-xl border border-line bg-paper-deep/40 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 text-small font-medium text-ink">
                  取素材
                  <span className="ml-1.5 text-micro font-normal text-ink-soft/85">
                    插到「{matField === 'goal' ? '本章目标' : '核心冲突'}」的光标处
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setMatOpen((v) => !v)}
                  aria-expanded={matOpen}
                  data-testid="plan-mat-toggle"
                  className="shrink-0 rounded-lg border border-line px-2 py-0.5 text-micro text-ink-soft hover:bg-paper-deep"
                >
                  {matOpen ? '收起' : '展开素材库'}
                </button>
              </div>
              {matOpen && (
                <div className="mt-2.5">
                  <MaterialPicker projectId={projectId} onInsert={insertIntoDraft} testid="planmat" />
                </div>
              )}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <Btn variant="ghost" onClick={() => setEditorId(null)}>
                取消
              </Btn>
              <Btn variant="primary" onClick={saveEditor}>
                保存
              </Btn>
            </div>
          </div>
        </Dialog>
      )}

      {/* P3-1 细纲历史版本抽屉（展示层拆到 PlanHistoryDrawer，逻辑留在本页） */}
      {historyId != null && (
        <PlanHistoryDrawer
          chapterIndex={sorted.find((c) => c.id === historyId)?.index ?? '?'}
          snaps={planSnaps}
          readOnly={readOnly}
          confirmSnapId={confirmSnapId}
          onClose={() => { setHistoryId(null); setConfirmSnapId(null) }}
          onSaveVersion={() => void savePlanVersion()}
          onConfirm={(id) => setConfirmSnapId(id)}
          onRestore={(snap) => void restorePlanSnapshot(snap)}
        />
      )}

      {sorted.length === 0 ? (
        <EmptyGuide
          tpl={tpl}
          readOnly={readOnly}
          adding={adding}
          onAdd={addChapter}
          onBatchImport={() => setImporting(true)}
        />
      ) : (
        <>
          {/* 检索 + 多维筛选：卷 / 状态 / 缺字段 / 报警级 / 钩子 / 爽点 / 有无正文，互相叠加 */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-small text-ink-soft">
              共 {sorted.length} 章
              {(kw || filterActive) && ` · 筛出 ${visible.length} 章`}
              {hasRanges && ' · 已按卷分段'}
            </div>
            <div className="w-64">
              <Input
                value={q}
                onChange={(e) => { setQ(e.target.value); touchFilter() }}
                placeholder="搜章号 / 标题 / 目标 / 冲突 / 钩子 / 爽点 / 状态 / 人物"
                aria-label="检索章节"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={activeViewId ?? ''}
              onChange={(e) => {
                const id = e.target.value
                if (id === '') { touchFilter(); return }
                const v = views.find((x) => x.id === id)
                if (v) applyView(v)
              }}
              aria-label="常用视图"
              className="h-7 max-w-[13rem] text-small"
            >
              <option value="">当前筛选</option>
              {views.map((v) => (
                <option key={v.id} value={v.id}>{v.name}</option>
              ))}
            </Select>
            {!readOnly && (
              <>
                <Btn size="xs" variant="ghost" onClick={() => setSaveOpen(true)}>
                  存为视图
                </Btn>
                {activeViewId && (
                  <Btn size="xs" variant="ghost" onClick={removeActiveView}>
                    删除视图
                  </Btn>
                )}
              </>
            )}
            {/* 第18项：高级筛选开关。收起时只是 hidden，筛选状态/视图保存逻辑一概不动 */}
            <Btn
              size="xs"
              variant={advancedOpen ? undefined : 'ghost'}
              onClick={() => setAdvancedOpen((v) => !v)}
              aria-expanded={advancedOpen}
              title="更多筛选：分组、支线、视角、报警级、钩子、爽点、正文"
              className={advancedActive && !advancedOpen ? 'ring-1 ring-brand/45' : undefined}
            >
              高级筛选{advancedActive && !advancedOpen ? ' ·' : ''}
            </Btn>
            <Select
              value={groupMode}
              onChange={(e) => {
                const m = e.target.value as GroupMode
                setGroupMode(m)
                saveGroupMode(m)
              }}
              aria-label="分组方式"
              className={`h-7 max-w-[9rem] text-small ${advancedOpen ? '' : 'hidden'}`}
            >
              <option value="volume">按卷分组</option>
              <option value="sideLine">按支线分组</option>
              <option value="viewpoint">按视角分组</option>
            </Select>
            <Select
              value={fVolume}
              onChange={(e) => { setFVolume(e.target.value); touchFilter() }}
              aria-label="按卷筛选"
              className="h-7 max-w-[13rem] text-small"
            >
              <option value="all">全部卷</option>
              {(volumes ?? []).map((v) => (
                <option key={v.id} value={String(v.id)}>
                  {volumeLabel(v)}
                </option>
              ))}
              <option value="none">未分卷</option>
            </Select>
            <Select
              value={fSideLine}
              onChange={(e) => { setFSideLine(e.target.value); touchFilter() }}
              aria-label="按支线筛选"
              className={`h-7 max-w-[13rem] text-small ${advancedOpen ? '' : 'hidden'}`}
            >
              <option value="all">全部支线</option>
              {sideLineOptions.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </Select>
            <Select
              value={fViewpoint}
              onChange={(e) => { setFViewpoint(e.target.value); touchFilter() }}
              aria-label="按视角筛选"
              className={`h-7 max-w-[13rem] text-small ${advancedOpen ? '' : 'hidden'}`}
            >
              <option value="all">全部视角</option>
              {viewpointOptions.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </Select>
            <Select
              value={fStatus}
              onChange={(e) => { setFStatus(e.target.value as typeof fStatus); touchFilter() }}
              aria-label="按状态筛选"
              className="h-7 max-w-[13rem] text-small"
            >
              <option value="all">全部状态</option>
              <option value="draft">未完成（待写/规划）</option>
              <option value="done">已完成（定稿/发布）</option>
            </Select>
            <Select
              value={fGap}
              onChange={(e) => { setFGap(e.target.value as typeof fGap); touchFilter() }}
              aria-label="按缺字段筛选"
              className="h-7 max-w-[13rem] text-small"
            >
              <option value="all">不限缺项</option>
              <option value="goal">缺目标</option>
              <option value="conflict">缺冲突</option>
              <option value="hook">缺钩子</option>
              <option value="pleasure">缺爽点</option>
              <option value="people">缺人物</option>
            </Select>
            <Select
              value={fAlarm}
              onChange={(e) => { setFAlarm(e.target.value as typeof fAlarm); touchFilter() }}
              aria-label="按报警级筛选"
              className={`h-7 max-w-[13rem] text-small ${advancedOpen ? '' : 'hidden'}`}
            >
              <option value="all">全部报警级</option>
              <option value="red">仅红警</option>
              <option value="yellow">仅黄警</option>
            </Select>
            <Select
              value={fHook}
              onChange={(e) => { setFHook(e.target.value); touchFilter() }}
              aria-label="按钩子类型筛选"
              className={`h-7 max-w-[13rem] text-small ${advancedOpen ? '' : 'hidden'}`}
            >
              <option value="all">全部钩子</option>
              {HOOK_TYPES.map((h) => (
                <option key={h} value={h}>{h}</option>
              ))}
            </Select>
            <Select
              value={fPleasure}
              onChange={(e) => { setFPleasure(e.target.value); touchFilter() }}
              aria-label="按爽点类型筛选"
              className={`h-7 max-w-[13rem] text-small ${advancedOpen ? '' : 'hidden'}`}
            >
              <option value="all">全部爽点</option>
              {PLEASURE_TYPES.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </Select>
            <Select
              value={fBody}
              onChange={(e) => { setFBody(e.target.value as typeof fBody); touchFilter() }}
              aria-label="按有无正文筛选"
              className={`h-7 max-w-[13rem] text-small ${advancedOpen ? '' : 'hidden'}`}
            >
              <option value="all">不限正文</option>
              <option value="has">已有正文</option>
              <option value="none">还没正文</option>
            </Select>
            {filterActive && (
              <Btn size="xs" variant="ghost" onClick={resetFilters}>
                清空筛选
              </Btn>
            )}
            <Btn
              size="xs"
              variant="ghost"
              onClick={cycleDensity}
              title="切换列表密度：宽松 / 紧凑 / 密集"
              aria-label="切换列表密度"
            >
              密度：{DENSITY_LABEL[density]}
            </Btn>
          </div>

          {!readOnly && selectedVisible.length > 0 && (
            /* 第19项：批量条改底部悬浮，不再占用表格上方一行的高度 */
            <div className="fixed bottom-4 left-1/2 z-30 flex max-w-[calc(100vw-3rem)] -translate-x-1/2 flex-wrap items-center gap-2 rounded-xl border border-brand/25 bg-surface px-3 py-2 shadow-[var(--elev-3)]">
              <span className="text-small font-medium text-ink">已选 {selectedVisible.length} 章</span>
              <Select
                value={bHook}
                onChange={(e) => setBHook(e.target.value)}
                aria-label="批量设置钩子类型"
                className="h-7 max-w-[9rem] text-small"
              >
                <option value="keep">钩子：不改</option>
                <option value="">钩子：清空</option>
                {HOOK_TYPES.map((h) => (
                  <option key={h} value={h}>{h}</option>
                ))}
              </Select>
              <Select
                value={bPleasure}
                onChange={(e) => setBPleasure(e.target.value)}
                aria-label="批量设置爽点类型"
                className="h-7 max-w-[9rem] text-small"
              >
                <option value="keep">爽点：不改</option>
                <option value="">爽点：清空</option>
                {PLEASURE_TYPES.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </Select>
              <Input
                type="number"
                min={0}
                step={100}
                value={bWordTarget}
                onChange={(e) => setBWordTarget(e.target.value)}
                placeholder="目标字数（留空不改）"
                aria-label="批量目标字数"
                className="h-7 w-28 text-small"
              />
              <Select
                value={bStatus}
                onChange={(e) => setBStatus(e.target.value as typeof bStatus)}
                aria-label="批量设置章节状态"
                className="h-7 max-w-[8rem] text-small"
              >
                <option value="keep">状态：不改</option>
                {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>状态：{o.label}</option>)}
              </Select>
              <Btn size="xs" onClick={() => void applyBatch()}>应用到所选</Btn>
              <Btn size="xs" variant="ghost" onClick={() => setSelected(new Set())}>清空选择</Btn>
            </div>
          )}

          {visible.length === 0 ? (
            <EmptyHint>
              没有符合{kw ? `「${q}」` : '当前筛选'}的章。换个词，或点「清空筛选」。
            </EmptyHint>
          ) : null}

          {/* 全局缩略对照条：按章数分桶，万章也只建 ~600 个按钮；点桶跳到首章 */}
          {sorted.length > 0 && (
            <div className="mb-2 rounded-xl border border-line bg-surface px-3 py-2">
              <div className="flex h-3 items-stretch gap-[1px]">
                {overviewBuckets.map((b, i) => {
                  const inView =
                    visibleRange.first != null &&
                    b.last.index >= visibleRange.first &&
                    b.first.index <= (visibleRange.last ?? b.first.index)
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => jumpTo(b.first.index)}
                      title={`第 ${b.first.index}–${b.last.index} 章（${b.count} 章）· 点此跳到首章`}
                      aria-label={`第 ${b.first.index}–${b.last.index} 章`}
                      style={{ flexGrow: b.count, flexBasis: 0 }}
                      className={`rounded-[1px] ${b.cls} ${inView ? 'ring-1 ring-inset ring-ink/50' : 'opacity-55'}`}
                    />
                  )
                })}
              </div>
              <div className="mt-1 flex items-center justify-between text-micro text-ink-soft">
                <span>第 {sorted[0].index} 章</span>
                <span>
                  全局概览 · 共 {sorted.length} 章
                  {visibleRange.first != null ? ` · 可视 ${visibleRange.first}–${visibleRange.last}` : ''}
                </span>
                <span>第 {sorted[sorted.length - 1].index} 章</span>
              </div>
            </div>
          )}

          {/* 细纲表：行高固定，长表按视口窗口化渲染 */}
          {visible.length > 0 && (
          <>
          <div
            ref={wrapRef}
            onPointerDown={startRubber}
            className="relative overflow-hidden rounded-xl border border-line bg-surface"
          >
          {/* 表头要黏住就得让表格自己滚：外层限高 + overflow-auto，thead 的单元格 sticky top-0。
              页面滚动照常，只是鼠标停在表上时滚的是表——长表时不用一路滚回顶部看列名。 */}
          {/* 高度跟着视口走，但不许小于 16rem（约 7 行）也不许高过 48rem：
              矮窗口下拉大留白会把表体挤成两三行，宽屏上又没必要一路滚下去。 */}
          <ScrollFade
            onScroll={onTableScroll}
            className="max-h-[clamp(16rem,calc(100vh-18rem),48rem)] overflow-auto overscroll-contain thin-scroll"
          >
            {/* 第20项：列显隐用作用域内的 nth-child 规则实现，不碰虚拟滚动列宽合计 */}
            {hiddenCols.length > 0 && (
              <style>{hiddenCols
                .map((k) => `.chapter-grid[data-hide] :is(th,td):nth-child(${COL_NTH[k]})`)
                .join(',') + '{display:none}'}</style>
            )}
            <table
              className="chapter-grid w-full min-w-[1180px] table-fixed border-collapse"
              data-hide={hideRule || undefined}
              onKeyDown={onGridKey}
            >
              <thead className="border-b border-line">
                <tr>
                  <th className={`${th} sticky top-0 left-0 z-30 w-10 bg-paper`}>
                    {!readOnly && (
                      <Checkbox
                        size="sm"
                        checked={allVisibleSelected}
                        onChange={toggleSelectAll}
                        aria-label="全选当前可见章节"
                      />
                    )}
                  </th>
                  <th className={`${th} sticky top-0 left-10 z-30 w-40 border-r border-line bg-paper`}>标题</th>
                  <th className={`${ths} relative`} style={{ width: cols.storyDay }}>故事天{colHandle('storyDay')}</th>
                  <th className={`${ths} relative`} style={{ width: cols.goal }}>本章目标{colHandle('goal')}</th>
                  <th className={`${ths} relative`} style={{ width: cols.conflict }}>核心冲突{colHandle('conflict')}</th>
                  <th className={`${ths} relative`} style={{ width: cols.hook }}>钩子{colHandle('hook')}</th>
                  <th className={`${ths} relative`} style={{ width: cols.pleasure }}>爽点{colHandle('pleasure')}</th>
                  <th className={`${ths} relative`} style={{ width: cols.people }}>出场人物{colHandle('people')}</th>
                  <th className={`${ths} relative`} style={{ width: cols.wordTarget }}>目标字数{colHandle('wordTarget')}</th>
                  <th className={`${ths} relative`} style={{ width: cols.words }}>实写{colHandle('words')}</th>
                  <th className={`${ths} relative`} style={{ width: cols.status }}>状态{colHandle('status')}</th>
                  <th className={`${ths} w-32`}>
                    <div className="flex items-center justify-between gap-1">
                      <span className="sr-only">操作</span>
                      {/* 第20项：列显隐配置 */}
                      <Popover
                        align="right"
                        label="显示或隐藏列"
                        panelClassName="w-44 p-1.5"
                        trigger={({ open, toggle }) => (
                          <button
                            onClick={toggle}
                            aria-expanded={open}
                            title="显示 / 隐藏列"
                            className="ml-auto rounded-md border border-line/70 px-1.5 py-0.5 text-small text-ink-soft/85 hover:border-brand/45 hover:text-brand"
                          >
                            列
                          </button>
                        )}
                      >
                        {() => (
                          <div className="space-y-0.5">
                            <div className="px-1 pb-1 text-small text-ink-soft/85">显示列</div>
                            {(Object.keys(COL_DEFAULTS) as ColKey[]).map((k) => (
                              <label key={k} className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-small hover:bg-paper-deep">
                                <input
                                  type="checkbox"
                                  checked={!hiddenCols.includes(k)}
                                  onChange={() => toggleCol(k)}
                                  className="accent-brand"
                                />
                                {{ storyDay: '故事天', goal: '本章目标', conflict: '核心冲突', hook: '钩子', pleasure: '爽点', people: '出场人物', wordTarget: '目标字数', words: '实写', status: '状态' }[k]}
                              </label>
                            ))}
                          </div>
                        )}
                      </Popover>
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody key={gridEpoch}>
                {topH > 0 && (
                  <tr aria-hidden style={{ height: topH }}>
                    <td colSpan={12} className="border-0 p-0" />
                  </tr>
                )}
                {shownGroups.map((g, gi) => {
                  // 只渲染窗口内的行；整组都在窗口外就整块跳过
                  const base = layout.starts[gi] + 1
                  const headIdx = layout.starts[gi]
                  const headIn = headIdx >= ws && headIdx < we
                  const from = Math.max(0, ws - base)
                  const to = Math.min(g.chapters.length, we - base)
                  if (to <= from && !headIn) return null
                  return (
                  <Fragment key={g.volume?.id ?? `group-${gi}`}>
                    {headIn && (
                      <tr className="bg-paper-deep/45" style={{ height: HEAD_H }}>
                        <td colSpan={12} className="px-2 py-2">
                          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-small text-ink-soft">
                            <span className="text-small font-medium text-ink">{g.label}</span>
                            {groupMode === 'volume' && g.volume ? (
                              <span className="text-ink-soft/85">{volumeRange(g.volume)}</span>
                            ) : groupMode === 'volume' ? (
                              <span className="text-ink-soft/85">不在任何卷的章范围里</span>
                            ) : null}
                            <span>{g.chapters.length} 章</span>
                            {g.chapters.length > 0 && (
                              <span className="tabular-nums">
                                目标 {g.chapters.reduce((s, c) => s + (c.wordTarget || 0), 0).toLocaleString()} 字 ·
                                实写 {g.chapters.reduce((s, c) => s + countWords(c.content), 0).toLocaleString()} 字
                              </span>
                            )}
                            {g.volume && (
                              <span>
                                四件 {[g.volume.goal, g.volume.conflict, g.volume.climax, g.volume.hook].filter((x) => (x ?? '').trim()).length}/4
                              </span>
                            )}
                            {g.chapters.length === 0 && <span className="text-warn-ink-soft">这一组还没有细纲</span>}
                          </div>
                        </td>
                      </tr>
                    )}
                    {g.chapters.slice(from, to).map((row) => {
                      const words = countWords(row.content)
                      return (
                        <tr
                          key={row.id}
                          id={`ch-${row.index}`}
                          data-ch={row.index}
                          style={{ height: rowH }}
                          className={`group border-b border-line/70 transition-colors last:border-0 ${
                            flash === row.index
                              ? 'bg-brand/[0.05]'
                              : dragOverId === row.id
                                ? 'border-brand/45 bg-brand/[0.05]'
                                : 'hover-row'
                          }`}
                        >
                          <td
                            data-drag-handle
                            onPointerDown={(e) => startDrag(e, row.id!)}
                            className={`sticky left-0 z-10 bg-surface px-1 text-center text-small text-ink-soft/85 group-hover-row ${
                              kw || readOnly ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'
                            }`}
                            title={kw ? '搜索时不能拖动排序' : '按住拖动排序；也可用行尾的上下移按钮'}
                            aria-roledescription="可拖动排序"
                            aria-label={`第 ${row.index} 章，可拖动排序`}
                          >
                            <div className="flex flex-col items-center gap-0.5">
                              {!readOnly && (
                                <Checkbox
                                  size="sm"
                                  checked={selected.has(row.id!)}
                                  onChange={() => toggleSelect(row.id!)}
                                  aria-label={`勾选第 ${row.index} 章`}
                                  onClick={(e) => e.stopPropagation()}
                                />
                              )}
                              <span>{row.index}</span>
                            </div>
                          </td>
                          <td className="sticky left-10 z-10 border-r border-line bg-surface px-1 group-hover-row">
                            <input
                              className={cell}
                              aria-label={`第 ${row.index} 章 标题`}
                              defaultValue={row.title ?? ''}
                              placeholder="未命名"
                              readOnly={readOnly}
                              onBlur={(e) => e.target.value !== row.title && save(row.id!, { title: e.target.value })}
                            />
                          </td>
                          <td className="px-1">
                            <input
                              type="number"
                              min={0}
                              step={1}
                              className={`${cell} ${isBackward(row) ? 'border-danger-line bg-danger-bg/60 text-danger-ink' : ''}`}
                              aria-label={`第 ${row.index} 章 故事天`}
                              defaultValue={row.storyDay ?? ''}
                              placeholder="—"
                              readOnly={readOnly}
                              title={isBackward(row) ? `时间倒流：第 ${row.storyDay} 天早于上一章` : undefined}
                              onBlur={(e) =>
                                Number(e.target.value || 0) !== (row.storyDay ?? 0) &&
                                save(row.id!, { storyDay: e.target.value === '' ? null : Number(e.target.value) })
                              }
                            />
                          </td>
                          <td className="px-1">
                            <div className="flex items-center gap-1">
                              <input
                                className={cell}
                                aria-label={`第 ${row.index} 章 本章目标`}
                                defaultValue={row.goal ?? ''}
                                placeholder="这一章要做什么"
                                readOnly={readOnly}
                                title={row.goal ?? ''}
                                onDoubleClick={() => !readOnly && openEditor(row)}
                                onBlur={(e) => e.target.value !== row.goal && save(row.id!, { goal: e.target.value })}
                              />
                              {!readOnly && (
                                <button
                                  onClick={() => openEditor(row)}
                                  title="展开写目标"
                                  aria-label={`第 ${row.index} 章 展开写目标`}
                                  className="shrink-0 rounded-md px-1 text-small text-ink-soft/85 hover:bg-paper-deep hover:text-ink"
                                >
                                  ⤢
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="px-1">
                            <div className="flex items-center gap-1">
                              <input
                                className={cell}
                                aria-label={`第 ${row.index} 章 核心冲突`}
                                defaultValue={row.conflict ?? ''}
                                placeholder="谁和谁冲突"
                                readOnly={readOnly}
                                title={row.conflict ?? ''}
                                onDoubleClick={() => !readOnly && openEditor(row)}
                                onBlur={(e) => e.target.value !== row.conflict && save(row.id!, { conflict: e.target.value })}
                              />
                              {!readOnly && (
                                <button
                                  onClick={() => openEditor(row)}
                                  title="展开写冲突"
                                  aria-label={`第 ${row.index} 章 展开写冲突`}
                                  className="shrink-0 rounded-md px-1 text-small text-ink-soft/85 hover:bg-paper-deep hover:text-ink"
                                >
                                  ⤢
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="px-1">
                            {(() => {
                              const h = chapterDirectionHint(dir, row)
                              return (
                                <Select
                                  className={`${cell} cursor-pointer ${row.hookType ? '' : 'bg-warn-bg'} ${
                                    h && h.drift ? 'border-l-2 border-l-warn-dot' : ''
                                  }`}
                                  aria-label={`第 ${row.index} 章 钩子类型`}
                                  title={h && h.drift ? `方向不一致：${h.text}` : undefined}
                                  value={row.hookType}
                                  disabled={readOnly}
                                  onChange={(e) => save(row.id!, { hookType: e.target.value })}
                                >
                                  <option value="">无</option>
                                  {HOOK_TYPES.map((h2) => (
                                    <option key={h2} value={h2}>
                                      {h2}
                                    </option>
                                  ))}
                                </Select>
                              )
                            })()}
                          </td>
                          <td className="px-1">
                            <Select
                              className={`${cell} cursor-pointer ${row.pleasureType ? '' : 'bg-warn-bg'}`}
                              aria-label={`第 ${row.index} 章 爽点类型`}
                              value={row.pleasureType}
                              disabled={readOnly}
                              onChange={(e) => save(row.id!, { pleasureType: e.target.value })}
                            >
                              <option value="">无</option>
                              {PLEASURE_TYPES.map((h) => (
                                <option key={h} value={h}>
                                  {h}
                                </option>
                              ))}
                            </Select>
                          </td>
                          <td className="px-1">
                            <CharacterPicker
                              label={`第 ${row.index} 章 出场人物`}
                              characters={characters}
                              value={row.characterIds ?? []}
                              readOnly={readOnly}
                              onChange={(ids) => save(row.id!, { characterIds: ids })}
                            />
                          </td>
                          <td className="px-1">
                            <input
                              type="number"
                              min={0}
                              step={100}
                              className={cell}
                              aria-label={`第 ${row.index} 章 目标字数`}
                              defaultValue={row.wordTarget}
                              readOnly={readOnly}
                              onBlur={(e) => Number(e.target.value) !== row.wordTarget && save(row.id!, { wordTarget: Number(e.target.value) || 0 })}
                            />
                          </td>
                          <td className="px-2 text-small text-ink-soft">{words || '—'}</td>
                          <td className="px-1">
                            {readOnly ? (
                              <span className="w-full">
                                <Badge tone={isDone(row.status) ? 'brand' : 'neutral'}>{statusLabel(row.status)}</Badge>
                              </span>
                            ) : (
                              <Select
                                value={row.status}
                                onChange={(e) => save(row.id!, { status: e.target.value as typeof row.status })}
                                aria-label={`第 ${row.index} 章 状态`}
                                title="章节状态"
                                className="h-7 w-full text-small"
                              >
                                {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                              </Select>
                            )}
                          </td>
                          <td className="px-1">
                            <div className="flex items-center gap-0.5">
                              <button
                                onClick={() => void openPlanHistory(row)}
                                title="看这一章的细纲历史版本"
                                aria-label={`第 ${row.index} 章 细纲历史`}
                                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-small text-ink-soft/85 hover:bg-paper-deep hover:text-brand opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                              >
                                ◷
                              </button>
                              {!readOnly && (
                                <>
                                <button
                                  onClick={() => moveBy(row.id!, -1)}
                                  disabled={row.id! === sorted[0]?.id || kw !== ''}
                                  title="上移一章"
                                  aria-label={`第 ${row.index} 章 上移一章`}
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-small text-ink-soft/85 hover:bg-paper-deep disabled:opacity-20 focus-visible:opacity-100"
                                >
                                  ↑
                                </button>
                                <button
                                  onClick={() => moveBy(row.id!, 1)}
                                  disabled={row.id! === sorted[sorted.length - 1]?.id || kw !== ''}
                                  title="下移一章"
                                  aria-label={`第 ${row.index} 章 下移一章`}
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-small text-ink-soft/85 hover:bg-paper-deep disabled:opacity-20 focus-visible:opacity-100"
                                >
                                  ↓
                                </button>
                                <button
                                  onClick={() => cloneChapter(row)}
                                  title="克隆本章（细纲复制，正文留空，插到后面）"
                                  aria-label={`第 ${row.index} 章 克隆本章`}
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-small text-ink-soft/85 hover:bg-paper-deep opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                                >
                                  ⧉
                                </button>
                                <button
                                  onClick={() => insertAfter(row.id!)}
                                  title="在后面插入一章"
                                  aria-label={`第 ${row.index} 章 在后面插入一章`}
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-small text-ink-soft/85 hover:bg-paper-deep opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                                >
                                  ＋
                                </button>
                                <ConfirmButton
                                  title={`删除第 ${row.index} 章（进回收站，7 天内可恢复）`}
                                  onConfirm={() => { cancelPending(row.id!); return trashChapter(row.id!) }}
                                  confirmText="移至回收站"
                                  confirmClassName="inline-flex h-6 items-center whitespace-nowrap rounded-md border border-danger-line-strong bg-danger-bg px-2 text-small text-danger-ink hover:bg-danger-bg-strong"
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-small text-ink-soft/85 transition-[color,background-color,border-color,box-shadow,transform,opacity] hover:bg-danger-bg hover:text-danger-ink opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                                />
                                {(volumes ?? []).length > 0 && (
                                  <Select
                                    value=""
                                    disabled={kw !== ''}
                                    onChange={(e) => {
                                      const v = Number(e.target.value)
                                      if (v) void moveToVolume(row.id!, v)
                                    }}
                                    aria-label={`第 ${row.index} 章 移到卷`}
                                    title="移到指定卷的卷尾"
                                    className="h-6 text-small opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                                    // 悬停才出现的「移到卷…」：按内容宽度长（w-full 会把卷名截成两个字），
                                    // 上限 14rem 防止长卷名把整行顶歪
                                    style={{ width: 'auto', maxWidth: '14rem' }}
                                  >
                                    <option value="" disabled>移到卷…</option>
                                    {(volumes ?? []).map((v) => (
                                      <option key={v.id} value={String(v.id)}>
                                        {volumeLabel(v)}
                                      </option>
                                    ))}
                                    </Select>
                                  )}
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </Fragment>
                  )
                })}
                {botH > 0 && (
                  <tr aria-hidden style={{ height: botH }}>
                    <td colSpan={12} className="border-0 p-0" />
                  </tr>
                )}
              </tbody>
            </table>
          </ScrollFade>
          {rubber && (
            <div
              className="pointer-events-none absolute z-40 border border-brand/45 bg-brand/8"
              style={{
                left: Math.min(rubber.anchorX, rubber.x),
                top: Math.min(rubber.anchorY, rubber.y),
                width: Math.abs(rubber.x - rubber.anchorX),
                height: Math.abs(rubber.y - rubber.anchorY),
              }}
            />
          )}
          </div>
          </>
          )}

          {alarms.length > 0 && (
            <details className="panel px-4 py-2.5">
              <summary className="flex cursor-pointer flex-wrap items-baseline gap-x-2 gap-y-1 text-small">
                <span className="font-medium text-ink">报警 {alarms.length} 条</span>
                <span className="text-ink-soft">
                  {alarmKinds.map((g) => `${g.label} ${g.items.length}`).join(' · ')}
                </span>
                <span className="ml-auto text-small text-ink-soft/70">点开看每一条</span>
              </summary>
              <div className="mt-3 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-0.5 rounded-lg border border-line p-0.5">
                    {(
                      [
                        ['all', `全部 ${alarms.length}`],
                        ['red', `红 ${reds}`],
                        ['yellow', `黄 ${alarms.length - reds}`],
                      ] as const
                    ).map(([k, label]) => (
                      <button
                        key={k}
                        onClick={() => setAlarmFilter(k)}
                        className={`rounded-md px-2 py-0.5 text-small transition-colors ${
                          alarmFilter === k ? 'bg-paper-deep text-ink' : 'text-ink-soft hover:text-ink'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <span className="text-small text-ink-soft">{shownAlarms.length} 条</span>
                </div>
                {shownAlarms.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-line px-3 py-3 text-center text-small text-ink-soft">
                    这个筛选下没有条目。
                  </div>
                ) : (
                  alarmKinds.map((g) => {
                    const shown = showAllAlarms ? g.items : g.items.slice(0, 8)
                    return (
                      <div key={g.code}>
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-small">
                          <span className={g.code === 'no-pleasure' || g.code === 'no-hook' ? 'text-danger-ink' : 'text-warn-ink'}>
                            {g.label}
                          </span>
                          <span className="tabular-nums text-ink-soft">
                            {g.items.length} {g.unit}
                          </span>
                          <span className="text-small text-ink-soft/75">{g.hint}</span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          {shown.map((a) => (
                            <span
                              key={a.id}
                              className="inline-flex h-6 items-center overflow-hidden rounded-md border border-line/70 bg-surface text-small"
                            >
                              <button
                                type="button"
                                title={`${a.title}\n${a.detail}`}
                                onClick={() => {
                                  if (a.chapterIndex != null) jumpTo(a.chapterIndex)
                                  else if (a.goto) navigate(a.goto.to)
                                }}
                                className="px-2 text-ink-soft transition-colors hover:text-brand"
                              >
                                {alarmChip(a)}
                              </button>
                              {(a.chapterIndex != null || a.goto) && (
                                <button
                                  type="button"
                                  title={a.chapterIndex != null ? '去正文写这一章' : (a.goto?.label ?? '去处理')}
                                  onClick={() =>
                                    a.chapterIndex != null
                                      ? navigate(`/manuscript?index=${a.chapterIndex}`)
                                      : navigate(a.goto!.to)
                                  }
                                  className="h-6 border-l border-line/70 px-1.5 text-ink-soft/70 transition-colors hover:bg-paper-deep hover:text-brand"
                                >
                                  ↗
                                </button>
                              )}
                            </span>
                          ))}
                          {!showAllAlarms && g.items.length > shown.length && (
                            <button
                              type="button"
                              onClick={() => setShowAllAlarms(true)}
                              className="inline-flex h-6 items-center px-1 text-small text-brand hover:underline"
                            >
                              还有 {g.items.length - shown.length} {g.unit}
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })
                )}
              </div>
            </details>
          )}

          {kw && (
            <div className="px-1 text-small text-ink-soft/85">
              搜索时拖拽排序先关掉 —— 顺序只在全量列表里改才安全。
            </div>
          )}
        </>
      )}

      {readOnly && (
        <div
          role="status"
          className="panel px-4 py-2.5 text-small leading-relaxed text-ink-soft"
        >
          当前身份「{role}」只能查看细纲：目标 / 冲突 / 钩子 / 爽点 / 人物不能改，新增、删除、排序、批量粘贴都在写库前再拦一次。
          {ROLE_HINT[role]} 要改细纲，在「协作与权限」切回作者。
        </div>
      )}

      <NextStepBar
        step="⑤ 细纲"
        to="/manuscript"
        nextLabel="⑥ 正文"
        items={[
          { label: '每章都有目标', ok: chapter.count > 0 && chapter.goalDone === chapter.count },
          { label: '每章都有冲突', ok: chapter.count > 0 && chapter.conflictDone === chapter.count },
          { label: '每章有人物', ok: chapter.count > 0 && chapter.peopleDone === chapter.count },
          { label: '钩子过半', ok: chapter.count > 0 && chapter.hookDone >= chapter.count * 0.6 },
          { label: '爽点过半', ok: chapter.count > 0 && chapter.pleasureDone >= chapter.count * 0.6 },
          { label: '没有红报警', ok: chapter.blocking === 0 },
        ]}
        blocking={chapter.blocking}
        note="细纲要做到：每章都知道要干什么、有什么冲突，钩子和爽点不连续断，没有红报警。别在细纲里写正文。"
      />
    </div>
  )
}

export function ChapterPlanPage() {
  return (
    <RequireProject>
      <ChapterPlanInner />
    </RequireProject>
  )
}

