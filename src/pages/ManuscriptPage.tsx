import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as GridKey, ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now, onChapterMetaDirty } from '../db/db'
import { chapterMetaOf, projectById } from '../db/queries'
import type { AnnotationRow, ChapterBrief, ChapterRow, SnapshotRow } from '../db/types'
import { RequireProject } from '../components/RequireProject'
import { PageSkeleton, Badge, Btn, EmptyHint, Select, Textarea } from '../components/ui'
import { ExportMenu } from '../components/ExportMenu'
import { MaterialAside } from '../components/MaterialAside'
import { Popover } from '../components/Popover'
import { Dialog } from '../components/Dialog'
import { useApp } from '../store/app'
import { toast } from '../lib/toast'
import { can, loadRole, ROLE_HINT } from '../lib/permission'
import { useRole } from '../lib/useRole'
import type { MemberRole } from '../db/types'
import { safeGet, safeNum, safeSet } from '../lib/storage'
import { scrollTextareaTo } from '../lib/scroll'
import { authorLabel, canReview, isOpen } from '../lib/review'
import { aiHealth, aiRevise, REVISE_LABEL, type ReviseMode } from '../lib/ai'
import { countWords, countWordsNoPunct } from '../lib/rules'
import { goalReading } from '../lib/goalText'
import { bandAt, segmentText, type Band } from '../lib/marks'
import { nextHit, replaceAllIn, replaceAt } from '../lib/replaceText'
import { applyReplace, revertReplace, scanReplace, type BatchEntry } from '../lib/batchReplace'
import { chapterQuery } from '../lib/chapterSearch'
import { splitSentences, sentenceAt, TTS_RATES, normalizeRate, type TtsRate } from '../lib/tts'
import { chapterSelfCheck, warnCount } from '../lib/selfCheck'
import { hasNumericValue } from '../lib/numericValue'
import { applyInsert } from '../lib/insertMaterial'
import { voiceSamples } from '../lib/voiceSamples'
import { presenceKey, beat, othersHere, leave, PRESENCE_BEAT } from '../lib/presence'
import { wordBand } from '../lib/wordBand'
import { bookDocx, chapterDocx } from '../lib/docx'
import { useDayKey } from '../lib/useDayKey'
import { isDone, normalizeStatus, STATUS_OPTIONS, statusAfterWrite } from '../lib/chapterStatusValue'
import { directionBrief, disciplineChecks, type DisciplineResult } from '../lib/directionBrief'
import { flushAllWrites, registerFlusher } from '../lib/flush'
import { clearRescue, readRescue, writeRescue, type Rescue } from '../lib/rescue'
import {
  AUTO_SNAP_KEEP, SNAPSHOT_KEEP, clearOldAutoSnapshots, groupSnaps, listSnapshots, snapshotChapter,
} from '../lib/snapshots'
import { AUTO_SNAP_GAP, shouldAutoSnap } from '../lib/autoSnap'
import { diffText, diffTwoVersions, summarizeDiff, type DiffRow } from '../lib/diff'
import { anchorAlive, relocateAnchor } from '../lib/annotation'
import { registerSaveHandler, type SaveOutcome } from '../lib/save'
import { changedByOther } from '../lib/writeGuard'
import { copyText } from '../lib/topicCard'
import { downloadFile } from '../lib/export'
import { chapterPlainText, chapterMd, normalizeBody, type GapMode, type IndentMode } from '../lib/singleChapter'
import { characterBrief } from '../lib/characterBrief'
import { formatDuration, charsPerMinute } from '../lib/sessionStats'
import { insertSceneBreak } from '../lib/sceneBreak'
import { useSaveStatus, saveLabel, markChapterSaved, markChapterSaving, markChapterError, type SaveEntry } from '../lib/saveStatus'
import { groupByVolume, volumeLabel, chapterWordsFallback, type VolumeGroup } from '../lib/volumes'
import { needsArm, armLabel } from '../lib/batchArm'
import { normalizeTypeVolume, normalizeTypeVoice, playClicks, previewType, type TypeVoice } from '../lib/typeSound'
import { mergeWithNext, moveChapter, splitChapter, type ChapterOpResult } from '../lib/chapterOps'
import { lastSeenMap } from '../lib/lastSeen'
import { ensureSettingRefs } from '../lib/settingIndex'

interface Conflict {
  /** 库里现在这一版（另一个标签页写的） */
  theirs: string
  at: number
}

/** 评审署名：登录名优先；单机没登录时写「本机作者 · 当前身份」，不要留空让人猜是谁 */
function reviewerName(): string {
  const name = safeGet('nf:sync-user')?.trim()
  if (name) return name
  const role = loadRole()
  return role === '作者' ? '本机作者' : `本机作者 · ${role}`
}

/**
 * 编辑器。
 * 多标签页同章是真实场景（作者经常开两三个窗口对照着改），
 * 所以每次落盘前都先看库里那行的 updatedAt 还是不是自己上次写的那一版：
 * 变了 = 别人动过，停下来让人选，绝不静默覆盖。
 */
function Editor({
  chapter,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  locate,
  zen,
  onZen,
  pos,
  focusAnn,
  role,
  canEdit,
}: {
  chapter: ChapterRow
  hasPrev: boolean
  hasNext: boolean
  onPrev: () => void
  onNext: () => void
  /** 当前身份：只读/编辑/运营不可改正文，见 ROLE_MATRIX */
  role: MemberRole
  canEdit: boolean
  /** 从校验页跳过来时带着被点名的词，直接选中它 */
  locate?: string
  /** 专注写作：把随查栏和章节列表都收起来，屏幕上只剩这一章 */
  zen?: boolean
  onZen?: (v: boolean) => void
  /** 这是第几章 / 共几章：底栏给一个位置感 */
  pos?: { at: number; total: number }
  /** 评审台点进来要看的批注 id：直接打开批注面板并高亮 */
  focusAnn?: number
}) {
  // 权限要用 ref 读：flush / unmount 的闭包是首次渲染时注册的，
  // 中途切身份（storage 事件）后不能还拿着旧的 canEdit。
  const canEditRef = useRef(canEdit)
  canEditRef.current = canEdit

  const [text, setText] = useState(chapter.content)
  /** 标题受控：外部（同步拉回/另一标签页）改了标题也能显示；只读态不写库 */
  const [titleDraft, setTitleDraft] = useState(chapter.title)
  useEffect(() => setTitleDraft(chapter.title), [chapter.title])
  /**
   * 标题/状态这类「章节元数据」的写入口。必须带 updatedAt：
   * outbox 按时间戳记账（db.ts 的 hook），不带新时间戳的改动在云端会被判为旧版丢掉。
   */
  const commitMeta = async (patch: Partial<ChapterRow>) => {
    if (!canEditRef.current) {
      toast(`当前身份「${role}」不能改正文信息`, 'error')
      return false
    }
    try {
      await db.chapters.update(chapter.id!, { ...patch, updatedAt: Date.now() })
      return true
    } catch (e) {
      toast(e instanceof Error ? `保存失败：${e.message}` : '保存失败', 'error')
      return false
    }
  }
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  // 写库真的抛错时才亮：顶栏要把「没存上」说出来，不能让作者以为存好了
  const [saveFailed, setSaveFailed] = useState(false)
  // 失败横幅只允许作者自己关：失败之后每一次新的失败都重新弹出来
  const [failDismissed, setFailDismissed] = useState(false)
  const markSave = useSaveStatus((s) => s.mark)
  /** 本章自己的落盘状态：切章后顶栏显示的是全书最后一笔，这里给读者一个「本章」的准数 */
  const chapterSave = useSaveStatus((s) => s.chapters[chapter.id!] as SaveEntry | undefined)
  const chapterSaveLabel = saveLabel(chapterSave)
  const [conflict, setConflict] = useState<Conflict | null>(null)
  const [rescue, setRescue] = useState<Rescue | null>(() => readRescue(chapter.id!))
  const timer = useRef<number | undefined>(undefined)
  const latest = useRef(chapter.content)
  const savedValue = useRef(chapter.content)
  /** 自己最后一次写库后拿到的 updatedAt，用来判断「别人动过没有」 */
  const baseStamp = useRef(chapter.updatedAt)
  /** 定位提示：跳过来把命中词选上，省掉自己在正文里翻 */
  const [locateTerm, setLocateTerm] = useState('')

  /* ── 写作纪律：方向页记的纪律在这里能一键对照本章，只查机器真能查的三类 ── */
  const dir = useLiveQuery(() => db.direction.get(chapter.projectId), [chapter.projectId])
  const [ruleResults, setRuleResults] = useState<DisciplineResult[] | null>(null)
  const runDiscipline = async () => {
    const list = (dir?.discipline ?? []).filter((x) => x.trim())
    if (!list.length) return
    let prevText = ''
    if (chapter.index > 1) {
      const rows = await db.chapters.where('projectId').equals(chapter.projectId).toArray()
      prevText = rows.find((r) => r.index === chapter.index - 1)?.content ?? ''
    }
    setRuleResults(disciplineChecks(text, list, prevText))
  }

  /** 排版三件套：字号、行距、栏宽。一天写几千字，字小行挤是真的会累 */
  const [typeOpen, setTypeOpen] = useState(false)
  /** 历史版本：误删整段之后唯一的退路 */
  const [histOpen, setHistOpen] = useState(false)
  /** 批注面板与新建批注输入 */
  const [annOpen, setAnnOpen] = useState(false)
  /** 批注列表筛选：评审台口径一致，默认看全部，可只看未处理 */
  const [annFilter, setAnnFilter] = useState<'all' | 'open'>('all')
  const [annBody, setAnnBody] = useState('')
  const [annConfirmId, setAnnConfirmId] = useState<number | null>(null)
  const [replyFor, setReplyFor] = useState<number | null>(null)
  const [replyBody, setReplyBody] = useState('')
  const [snaps, setSnaps] = useState<SnapshotRow[]>([])
  /** 历史浮层是否开着：自动存档成功后要顺手刷新列表，但 interval 不能因为开关浮层而重置 */
  const histRef = useRef(false)
  /** 「清理自动存档」的二次确认 */
  const [clearArmed, setClearArmed] = useState(false)
  const [confirmId, setConfirmId] = useState<number | null>(null)
  /** 正在和哪一版历史做对照；null = 只看列表 */
  const [compareId, setCompareId] = useState<number | null>(null)
  /** 任选两版逐段对照：两个下拉各选一版，互相独立（第 22 项） */
  const [pairA, setPairA] = useState<number | null>(null)
  const [pairB, setPairB] = useState<number | null>(null)
  /** Ctrl+F 文内查找：浏览器自带的查找框看不见 textarea 里的字 */
  const [findOpen, setFindOpen] = useState(false)
  /** 替换为…：跟查找词一样常驻，关掉查找条不清空（作者常常是同一次改写） */
  const [replTerm, setReplTerm] = useState('')
  /** 替换范围：本章默认；本卷 / 全书要先扫一遍给数字，再动手 */
  const [replScope, setReplScope] = useState<'chapter' | 'volume' | 'book'>('chapter')
  const [batch, setBatch] = useState<{
    phase: 'scan' | 'confirm' | 'run' | 'done'
    label: string
    ids: number[]
    done: number
    total: number
    hits: number
    chapters: number
    canceled?: boolean
    failed?: number
    taken?: BatchEntry[]
  } | null>(null)
  const batchCancel = useRef(false)
  /* 大范围替换的第二道门：≥BIG_BATCH 章时「开始替换」要点两次（第一次只 arm）。
     和「覆盖导入」同一套心智 —— 一次改掉半本书的代价，值得多点一下。 */
  const [batchArm, setBatchArm] = useState(false)
  const [findTerm, setFindTerm] = useState('')
  const [findHit, setFindHit] = useState<{ total: number; nth: number } | null>(null)
  /* 命中词的持久底纹：选中会随「点别处」消失，这条不会，改完字才清。
     清单原本想画全部命中，但一章里「他」能命中几百处，满屏黄斑反而看不清正文，
     所以只标当前这一条 —— 查找的正事是「知道刚才跳到哪」。 */
  const [findRange, setFindRange] = useState<{ start: number; end: number; term: string } | null>(null)
  const [fs, setFs] = useState(() => safeNum('nf:fs', 15))
  const [lh, setLh] = useState(() => safeNum('nf:lh', 1.95))
  /* 正文底纹开关：all 常开 / review 仅审阅 / off 关。默认仅审阅 ——
     作者自己写的时候纸面要干净，编辑进来审稿时该一眼看到意见落在哪一句。 */
  const [markPref, setMarkPref] = useState<'off' | 'review' | 'on'>(() => {
    const v = safeGet('nf:marks')
    return v === 'off' || v === 'on' ? v : 'review'
  })
  const pickMark = (v: 'off' | 'review' | 'on') => {
    setMarkPref(v)
    safeSet('nf:marks', v)
  }
  /* 栏宽的单位是「字」，旧版存的是 rem（42/50），这里一次性归一到新三档，老偏好别停在档外 */
  const [cw, setCw] = useState(() => {
    const v = Math.round(safeNum('nf:cw', 40))
    if (v === 34) return 34
    if (v === 46 || v === 50) return 46
    return 40
  })
  /** 打字机滚动：输入时把光标固定在视口 1/3，不用手动往下拖 */
  const [typewriter, setTypewriter] = useState(() => safeGet('nf:typewriter') === '1')
  /* 打字机音效音量：0 = 静音。默认有声（开打字机的人就是想听那种手感），
     但只在打字机开着时才响，平时写稿一声都没有 —— 见 lib/typeSound.ts */
  const [typeVol, setTypeVol] = useState(() => normalizeTypeVolume(safeGet('nf:type-sound')))
  const [typeVoice, setTypeVoice] = useState<TypeVoice>(() => normalizeTypeVoice(safeGet('nf:type-voice')))
  const pickType = (k: 'fs' | 'lh' | 'cw', v: number) => {
    safeSet(`nf:${k}`, String(v))
    if (k === 'fs') setFs(v)
    else if (k === 'lh') setLh(v)
    else setCw(v)
  }
  /* 字体（9-1）：auto = 跟随主题（浅色宋体、深色黑体）。选定之后就固定下来，
     主题不再偷偷换 —— 深色下写字觉得宋体糊、但作者就是想要宋体时，得让他选。
     清单第三档写的是 song，可 song 和 serif 在中文里就是同一族（Songti/SimSun），
     三档里留个重复的没意义，换成楷体。 */
  const [typeface, setTypeface] = useState<'auto' | 'serif' | 'sans' | 'kai'>(() => {
    const v = safeGet('nf:typeface')
    return v === 'serif' || v === 'sans' || v === 'kai' ? v : 'auto'
  })
  const pickTypeface = (v: 'auto' | 'serif' | 'sans' | 'kai') => {
    setTypeface(v)
    safeSet('nf:typeface', v)
  }
  /* 纸面（9-2）：只给正文这一列上底色，别的页面一格都不动 */
  const [sheet, setSheet] = useState<'plain' | 'cream' | 'olive'>(() => {
    const v = safeGet('nf:sheet')
    return v === 'cream' || v === 'olive' ? v : 'plain'
  })
  const pickSheet = (v: 'plain' | 'cream' | 'olive') => {
    setSheet(v)
    safeSet('nf:sheet', v)
  }
  /* 段距（9-3）：纯文本只有「空一行 / 不空行」两种物理状态，第三个真实存在的格式是
     「段间不空行 + 段首缩进两字」。三档都只作用于导出与复制 —— textarea 里每个换行
     都占满一整行，做不出半行段距，写成「编辑器里也能看到」就是骗人。 */
  const [paragap, setParagap] = useState<GapMode>(() => {
    const v = safeGet('nf:paragap')
    return v === 'flat' || v === 'indent' ? v : 'blank'
  })
  const pickGap = (v: GapMode) => {
    setParagap(v)
    safeSet('nf:paragap', v)
  }
  /** 纸面宽度按「目标字数 × 字号」算。原来栏宽写死 rem（42rem），字号一改行长就失真：
   *  15px 配 42rem 是 45 字/行，已经超过「中文 40 来字要回行」的舒适线。
   *  专注模式也不再偷偷加宽到 50rem（那是 53 字/行），只负责藏起两侧。 */
  const paperW = Math.round(cw * fs)

  /* ── 选中一段 → AI 只改写法（润色 / 降重 / 降 AI 味），情节一个字都不许动 ── */
  const aiCfg = useApp((s) => s.ai)
  const aiReady = aiCfg.enabled && aiHealth(aiCfg).ok
  const [sel, setSel] = useState<{ start: number; end: number; text: string } | null>(null)
  const [revising, setRevising] = useState<ReviseMode | null>(null)
  const [revised, setRevised] = useState<{
    mode: ReviseMode
    start: number
    before: string
    after: string
    cands: string[]
    nth: number
  } | null>(null)
  const [revErr, setRevErr] = useState('')
  /* 应用级撤销/重做：每步记一份改动前的文本+光标，各留最近 200 步（长篇一次坐下来常常要退几十步）。
     受控 textarea 的 value 由 React 改写，原生撤销栈会被打断，所以自己记两份。 */
  const UNDO_LIMIT = 200
  /* 一次撤销退多少：600ms 内的连续输入并成一步，一条最多并 30 个字。
     不合并的话 200 步只够退 200 个字，日更 6000 字等于没有撤销纵深；
     只按时间并又会让"一口气敲进去的整段"一步退光，所以再加一个字数上限。 */
  const UNDO_MERGE_MS = 600
  const UNDO_MERGE_CHARS = 30
  type TextSnap = { text: string; caret: number }
  const undoStack = useRef<TextSnap[]>([])
  const redoStack = useRef<TextSnap[]>([])
  /* 当前这条撤销记录还在吸收输入吗：上次输入时刻 + 已并进多少字 */
  const undoBucket = useRef<{ at: number; chars: number } | null>(null)

  /** 压一步撤销；chars 是这一步动了多少字，留给下一次判断能不能继续并 */
  const pushUndo = (text: string, caret: number, chars = 0) => {
    undoStack.current.push({ text, caret })
    if (undoStack.current.length > UNDO_LIMIT) undoStack.current.shift()
    undoBucket.current = { at: Date.now(), chars }
  }
  /* 中文输入法：拼音还在候选框里的时候 input 事件也照报。
     组合期间只更新显示，不压撤销栈、不落库；上屏那一下才算一步。 */
  const preCompose = useRef<string | null>(null)

  const bodyEl = () => document.getElementById('manuscript-body') as HTMLTextAreaElement | null
  const annotations = useLiveQuery(
    () =>
      db.annotations
        .where('projectId')
        .equals(chapter.projectId)
        .filter((r) => r.chapterNo === chapter.index)
        .toArray(),
    [chapter.projectId, chapter.index],
  )
  /** 从评审台点「去处理」进来：把对应的批注面板打开，不用自己再翻。 */
  useEffect(() => {
    if (focusAnn && annotations?.some((a) => a.id === focusAnn)) {
      setAnnOpen(true)
      setTimeout(() => document.getElementById(`ann-${focusAnn}`)?.scrollIntoView({ block: 'center' }), 50)
    }
  }, [focusAnn, annotations])
  /* 这一章上次停在哪个字、滚到哪儿（按章存）。
     长篇写到一半跑去查设定、再切回来，正文应该还在刚才那一屏，而不是回到开头。 */
  const posKey = `nf:pos:${chapter.id}`
  const posRef = useRef<{ caret: number; top: number } | null>(null)
  const posTimer = useRef(0)
  const writePos = () => {
    if (posRef.current) safeSet(posKey, JSON.stringify(posRef.current))
  }
  const touchPos = () => {
    const el = bodyEl()
    if (!el) return
    posRef.current = { caret: el.selectionStart ?? 0, top: el.scrollTop }
    if (posTimer.current) return
    // 滚动/输入事件很密，1.2 秒写一次 localStorage 就够；卸载时另有一次立即写
    posTimer.current = window.setTimeout(() => {
      posTimer.current = 0
      writePos()
    }, 1200)
  }

  /** 少于 8 个字不值得花一次请求；空选区就当没选 */
  const readSel = () => {
    touchPos()
    const el = bodyEl()
    if (!el) return
    const start = el.selectionStart
    const end = el.selectionEnd
    const picked = el.value.slice(start, end)
    const next = end - start >= 8 && picked.trim() ? { start, end, text: picked } : null
    // 光标每次移动都会触发（onSelect/onMouseUp/onKeyUp）：值没变就别建新对象，
    // 否则批注按钮跟着每次移动重渲染。
    setSel((prev) =>
      prev === next ||
      (prev && next && prev.start === next.start && prev.end === next.end && prev.text === next.text)
        ? prev
        : next,
    )
  }

  const saveAnnotation = async () => {
    const role = loadRole()
    if (!canReview(role)) {
      toast(`当前身份「${role}」不能写批注；要提意见请切到编辑或作者`, 'error')
      return
    }
    if (!sel) {
      toast('先在正文里圈一段，再记批注', 'error')
      return
    }
    const body = annBody.trim()
    if (!body) {
      toast('批注内容先写一句', 'error')
      return
    }
    // 选好之后正文又变了（多标签、AI 替换、自己误改）：偏移对不上就别把批注钉错地方
    if (!anchorAlive(latest.current, { start: sel.start, end: sel.end, anchor: sel.text })) {
      toast('这段正文刚变过，批注位置对不上了，请重新圈一段', 'error')
      setSel(null)
      return
    }
    await db.annotations.add({
      projectId: chapter.projectId,
      chapterNo: chapter.index,
      start: sel.start,
      end: sel.end,
      anchor: sel.text,
      body,
      author: reviewerName(),
      role,
      status: 'open',
      createdAt: now(),
      updatedAt: now(),
    })
    setAnnBody('')
    toast('批注已记下')
  }

  const toggleAnnStatus = async (a: AnnotationRow) => {
    const role = loadRole()
    if (!canReview(role)) {
      toast(`当前身份「${role}」不能处理评审意见`, 'error')
      return
    }
    const resolved = isOpen(a)
    await db.annotations.update(a.id!, {
      status: resolved ? 'resolved' : 'open',
      resolvedAt: resolved ? now() : undefined,
      updatedAt: now(),
    })
    toast(resolved ? '已标记处理' : '已重新打开', 'ok')
  }

  const saveReply = async (a: AnnotationRow) => {
    const role = loadRole()
    if (!canReview(role)) {
      toast(`当前身份「${role}」不能回复评审意见`, 'error')
      return
    }
    const body = replyBody.trim()
    if (!body) {
      toast('回复先写一句', 'error')
      return
    }
    await db.annotations.update(a.id!, {
      reply: body,
      replyBy: reviewerName(),
      replyAt: now(),
      updatedAt: now(),
    })
    setReplyFor(null)
    setReplyBody('')
    toast('回复已记下', 'ok')
  }

  const jumpToAnn = (ann: { start: number; end: number; anchor: string }) => {
    const el = bodyEl()
    if (!el) return
    if (!anchorAlive(latest.current, ann)) {
      const rel = relocateAnchor(latest.current, ann.anchor)
      if (!rel) {
        toast('这段原文已经找不到了', 'error')
        return
      }
    el.focus()
    el.setSelectionRange(rel.start, rel.end)
    scrollTextareaTo(el, rel.start)
    return
  }
  el.focus()
  el.setSelectionRange(ann.start, ann.end)
  scrollTextareaTo(el, ann.start)
  }

  const deleteAnn = async (id: number) => {
    const role = loadRole()
    if (!canReview(role)) {
      toast(`当前身份「${role}」不能删除批注`, 'error')
      return
    }
    await db.annotations.delete(id)
    setAnnConfirmId(null)
  }

  const doRevise = async (mode: ReviseMode) => {
    if (!canEdit || !sel || revising) return
    setRevising(mode)
    setRevErr('')
    try {
      const cands = await aiRevise(aiCfg, mode, sel.text, directionBrief(dir).aiLines)
      setRevised({ mode, start: sel.start, before: sel.text, after: cands[0], cands, nth: 0 })
    } catch (e) {
      setRevErr(e instanceof Error ? e.message : '改写失败')
    } finally {
      setRevising(null)
    }
  }

  const nextCand = () => {
    setRevised((r) =>
      r && r.cands.length > 1
        ? { ...r, nth: (r.nth + 1) % r.cands.length, after: r.cands[(r.nth + 1) % r.cands.length] }
        : r,
    )
  }

  /** 替换是人点的：点之前原文一直是原文，点之后留一步撤销 */
  const applyRevise = async () => {
    if (!canEditRef.current) return
    const el = bodyEl()
    const r = revised
    if (!el || !r) return
    const cur = el.value
    if (cur.slice(r.start, r.start + r.before.length) !== r.before) {
      setRevised(null)
      setRevErr('这一段刚被改过，位置对不上了，重新选一次再改写')
      return
    }
    // 替换会整段盖掉原文，但它同样是一次写库：先按 flush 的规则比一次基准，
    // 这一章刚在别处被改过时改写结果没有落脚点，交给下面的冲突条，别拿旧文本盖上去。
    const row = await db.chapters.get(chapter.id!)
    const other = changedByOther(row, baseStamp.current, latest.current)
    if (other) {
      setConflict(other)
      setRevErr('这一章刚在别处被改过，先处理下面的冲突再替换')
      return
    }
    // 改写前的原文先留一版：历史里能找回「AI 动手之前」的样子
    await snapshotChapter(chapter, cur, 'AI 改写前')
    // 上面两次 await 期间用户可能又打了字，替换位置按最新正文重算一次
    const now = bodyEl()?.value ?? ''
    if (now.slice(r.start, r.start + r.before.length) !== r.before) {
      setRevised(null)
      setRevErr('这一段刚被改过，位置对不上了，重新选一次再改写')
      return
    }
    undoBucket.current = null // 替换自成一步，不和后面的输入并
    // 替换只是 onChange 的一次调用：撤销栈里已经是一步，Ctrl+Z 就能退回去。
    // 界面上另挂一条「刚替换了一段 → 撤销」是同一件事的第二个入口，删掉。
    onChange(now.slice(0, r.start) + r.after + now.slice(r.start + r.before.length))
    setRevised(null)
    setSel(null)
    setRevErr('')
    toast(`已替换这一段（${REVISE_LABEL[r.mode]}）`, 'ok')
  }


  useEffect(() => {
    if (!locate) return
    const el = document.getElementById('manuscript-body') as HTMLTextAreaElement | null
    if (!el) return
    const at = el.value.indexOf(locate)
    // 正文里已经改掉了那句话：就别再摆一条「已选中」的假提示
    if (at < 0) return
    setLocateTerm(locate)
    setFindRange({ start: at, end: at + locate.length, term: locate })
    el.focus()
    el.setSelectionRange(at, at + locate.length)
    // 选完还要把它滚到画面中间：比例估算在中文长章里会差几屏，用镜像精确量
    scrollTextareaTo(el, at)
  }, [locate])

  /* 回到这一章：把上次的光标和滚动位置放回去。
     不 focus —— 刚点完章节下拉就把焦点拽进正文，接着想点「导出」会点不到。 */
  useEffect(() => {
    if (locate) return // 外部带着词来定位时，以那个词为准
    const raw = safeGet(posKey)
    if (!raw) return
    let saved: { caret: number; top: number } | null = null
    try {
      saved = JSON.parse(raw)
    } catch {
      saved = null
    }
    const el = bodyEl()
    if (!saved || !el) return
    const caret = Math.max(0, Math.min(saved.caret ?? 0, el.value.length))
    el.setSelectionRange(caret, caret)
    el.scrollTop = saved.top ?? 0
    // 字体/换行算完行高才定，隔一帧再校一次，否则长文会偏几行
    requestAnimationFrame(() => {
      if (el.isConnected) el.scrollTop = saved!.top ?? 0
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posKey, locate])

  useEffect(() => {
    return () => {
      window.clearTimeout(posTimer.current)
      writePos()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posKey])

  /** 强制写一版（冲突里选了「用我的」时用），跳过比对 */
  const forceSave = async (content: string) => {
    if (!canEditRef.current) return // 只读身份连冲突处理都不许写库
    const at = Date.now()
    // 被覆盖的那一版先留一版后悔药：点错「用对方的覆盖我」还能从历史里找回来
    const current = savedValue.current
    if (current && current !== content) {
      await snapshotChapter(chapter, current, '冲突覆盖前留底')
    }
    // 先更新本地基准再写库：liveQuery 的回声可能早于 Promise 完成，
    // 基准落后就会把自己的写当成「别人改的」，自己跟自己冲突。
    latest.current = content
    setText(content)
    undoStack.current = [] // 整章换成了另一版，之前的撤销/重做步骤已经没有落点
    redoStack.current = []
    undoBucket.current = null
    const row = await db.chapters.get(chapter.id!)
    await db.chapters.update(chapter.id!, {
      content,
      updatedAt: at,
      writtenAt: at,
      // 强制覆盖也是一次真写入：规划/待写章要跟着进写作中，别停在待写
      status: statusAfterWrite(row?.status ?? chapter.status),
    })
    // 落盘之后才认这一版是「已存」：写失败时基准留在原处，下一次 flush 还会重试
    savedValue.current = content
    baseStamp.current = at
    setSaveFailed(false)
    clearRescue(chapter.id!)
    setRescue(null)
    setSavedAt(at)
  }

  /** 覆盖类按钮统一走二次确认：冲突条/rescue 条都不能一点就没了 */
  const [confirmOverwrite, setConfirmOverwrite] = useState<'mine' | 'theirs' | 'rescue' | null>(null)
  const doOverwrite = async (which: 'mine' | 'theirs' | 'rescue') => {
    if (!canEditRef.current) return
    const content = which === 'mine' ? latest.current : which === 'rescue' ? rescue?.content : conflict?.theirs
    if (content == null) return
    try {
      await forceSave(content)
      setConflict(null)
      setConfirmOverwrite(null)
    } catch (e) {
      toast(e instanceof Error ? `覆盖失败：${e.message}` : '覆盖失败', 'error')
    }
  }

  useEffect(() => {
    if (saving) {
      markSave('saving')
      markChapterSaving(chapter.id!)
    } else if (saveFailed) {
      markSave('failed', undefined, '写入失败，改动还在这台电脑上，别关窗口')
      markChapterError(chapter.id!)
    } else if (savedAt) {
      markSave('saved', savedAt)
      markChapterSaved(chapter.id!, savedAt)
    }
  }, [saving, saveFailed, savedAt, markSave, chapter.id])

  // 上一轮是关页/崩溃丢的（reason=unload）：库里没有更新的一版就自动写回去，不用人点
  useEffect(() => {
    if (!rescue || rescue.reason !== 'unload') return
    if (rescue.content === latest.current) {
      clearRescue(chapter.id!)
      setRescue(null)
      return
    }
    // 期间别的标签页写得更晚：交回原来的冲突条，不擅自覆盖
    if (chapter.updatedAt > rescue.at) {
      setRescue({ ...rescue, reason: 'conflict' })
      return
    }
    void forceSave(rescue.content)
    // 进场只试一次；之后的落盘仍走正常 flush
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const flush = async (opts?: { reason?: string }): Promise<SaveOutcome> => {
    // 只读/编辑/运营身份一行字都不许写。这里是最底层的写入口，
    // 即使 UI 漏了某个按钮，也不会把别人的稿子改掉。
    if (!canEditRef.current) return { status: 'clean' }
    if (latest.current === savedValue.current) {
      // 内容没变，但「手动保存」是作者唯一的存档动作：库里这一版也该落一个点。
      // 原来这里直接 return clean，加上落盘时会把 savedValue 追平，
      // 结果 Ctrl+S 几乎永不产生快照（实测连按 Ctrl+S 快照数始终 0），历史列表等于摆设。
      if (opts?.reason) {
        const kept = await snapshotChapter(chapter, latest.current, opts.reason)
        return kept ? { status: 'clean', snapshotted: true } : { status: 'clean' }
      }
      return { status: 'clean' }
    }
    // 关页/崩溃兜底：IndexedDB 的写是异步的，unload 时可能来不及；先同步塞进 localStorage
    writeRescue(chapter.id!, latest.current, 'unload')
    const row = await db.chapters.get(chapter.id!)
    // 章已经被删进回收站（或者被别的标签页删了）：没有可写的目标，也不在这儿重建一行
    if (!row) return { status: 'clean' }
    const other = changedByOther(row, baseStamp.current, latest.current)
    if (other) {
      writeRescue(chapter.id!, latest.current, 'conflict')
      // 每 20ms 的 onChange 都会走到这里；同一次冲突只更新一次 state，
      // 别让红条反复重渲染、rescue 反复写 localStorage
      setConflict((c) => (c && c.at === other.at && c.theirs === other.theirs ? c : other))
      return { status: 'conflict', at: other.at }
    }
    const at = Date.now()
    const prev = savedValue.current
    const mine = latest.current
    // 后悔药：手动保存前留一版；一次削掉 300 字以上也留一版（误删整段就是这种形状）
    if (opts?.reason || prev.length - mine.length >= 300) {
      await snapshotChapter(chapter, prev, opts?.reason ?? '删掉一大段前')
    }
    // 基准先走一步：liveQuery 的回声可能早于 Promise 完成，基准落后就会把自己的写当成「别人改的」。
    // 但写库失败必须退回去 —— 否则下一次 flush 以为已经存过，这一章的字就永远留在内存里。
    const prevSaved = savedValue.current
    const prevStamp = baseStamp.current
    savedValue.current = mine
    baseStamp.current = at
    setSaving(true)
    try {
      // 首次落笔：规划/待写自动进「写作中」；已在写/已完成的不动，不覆盖作者手动选择
      await db.chapters.update(chapter.id!, {
        content: mine,
        updatedAt: at,
        writtenAt: at,
        status: statusAfterWrite(row.status),
      })
    } catch (e) {
      savedValue.current = prevSaved
      baseStamp.current = prevStamp
      setFailDismissed(false)
      setSaveFailed(true)
      return { status: 'failed', message: e instanceof Error ? e.message : '写入失败' }
    } finally {
      setSaving(false)
    }
    setSaveFailed(false)
    setSavedAt(at)
    // 库里有这一版了，兜底副本就没用了
    clearRescue(chapter.id!)
    setRescue(null)
    return { status: 'saved', at }
  }

  /**
   * 定时自动存档（8-3）：每 gap（默认 10 分钟）留一版，只在有字、且内容与上一版不同时留。
   * 不挂在 flush 上是因为「写完最后一句就停手」的人，flush 之后再也不会触发 ——
   * 而恰恰是那种时刻最需要一版存档。定时器 30 秒醒一次看该不该动手，开销可以忽略。
   */
  const autoGap = useMemo(() => {
    const v = safeNum('nf:autosnap-gap', 0)
    return v > 0 ? v : AUTO_SNAP_GAP
  }, [])
  useEffect(() => {
    let lastAt = Date.now()
    const tick = () => {
      if (!canEditRef.current) return
      if (!shouldAutoSnap(Date.now(), lastAt, autoGap)) return
      if (!latest.current.trim()) return
      lastAt = Date.now()
      void snapshotChapter(chapter, latest.current, '自动存档').then(async (kept) => {
        if (!kept || !histRef.current || !chapter.id) return
        setSnaps(await listSnapshots(chapter.id))
      })
    }
    const t = window.setInterval(tick, Math.min(30000, Math.max(200, Math.floor(autoGap / 4))))
    return () => window.clearInterval(t)
    // chapter 的 id/projectId/index 在一章内不变；换章要重新计时
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapter.id, autoGap])

  /** 按钮和 Ctrl+S 走同一条路：结果由这里翻译成人话 */
  const saveNow = async () => {
    if (!canEditRef.current) {
      toast(`当前身份「${role}」不能改正文；要提意见请切到作者或编辑写批注`, 'error')
      return
    }
    const r = await flush({ reason: '手动保存前' })
    if (r.status === 'saved') toast('已保存', 'ok')
    else if (r.status === 'clean') toast(r.snapshotted ? '内容没变，已留一个存档点' : '没有新的改动')
    else if (r.status === 'conflict') toast('另一处已经改过这一章，先处理下面的冲突', 'error')
    else toast(`保存失败：${r.message}`, 'error')
  }

  /**
   * 失败横幅上的「重试保存」：和 Ctrl+S 走同一条 flush。
   * 不复用 saveNow 是因为这里不该再弹「没有新的改动」这种安慰话 ——
   * 人在焦虑状态，只要两种回答：写进去了 / 还是没写进去。
   */
  const retrySave = async () => {
    if (!canEditRef.current) {
      toast(`当前身份「${role}」不能改正文`, 'error')
      return
    }
    const r = await flush({ reason: '手动保存前' })
    if (r.status === 'saved' || r.status === 'clean') {
      setFailDismissed(false)
      toast(r.status === 'clean' && r.snapshotted ? '已经写进数据库了，顺手留了一个存档点' : '已经写进数据库了', 'ok')
    } else if (r.status === 'conflict') {
      toast('另一处改过这一章，先处理下面的冲突', 'error')
    } else {
      toast(`还是没存上：${r.message}`, 'error')
    }
  }

  /** 场景分隔：在光标处插入分隔线，走正常 onChange 记一步撤销、20ms 落盘 */
  const insertBreak = () => {
    if (!canEditRef.current) return
    const el = bodyEl()
    if (!el) return
    const res = insertSceneBreak(el.value, el.selectionStart ?? el.value.length)
    onChange(res.text)
    requestAnimationFrame(() => el.setSelectionRange(res.caret, res.caret))
  }

  /** 素材卡：把一段素材正文插进这一章。走 onChange —— 撤销栈、20ms 落盘、冲突检测都跟着正常走 */
  const insertBlock = (block: string, where: 'caret' | 'end') => {
    if (!canEditRef.current) {
      toast('当前是只读或审阅模式，改不了正文', 'error')
      return
    }
    const el = bodyEl()
    const r = applyInsert(latest.current, el?.selectionStart ?? latest.current.length, block, where)
    if (r.text === latest.current) {
      toast('这条素材没有可插的正文', 'error')
      return
    }
    onChange(r.text)
    requestAnimationFrame(() => el?.setSelectionRange(r.caret, r.caret))
  }

  /** 复制/导出本章：先把没落盘的字 flush 进去，再取 latest，避免拷到上一拍的旧文本 */
  const copyChapter = async () => {
    const r = await flush()
    if (r.status === 'conflict') {
      toast('这一章有冲突，先处理再复制', 'error')
      return
    }
    const text = chapterPlainText({ content: latest.current }, { gap: paragap })
    if (!text) {
      toast('这一章还没有正文', 'error')
      return
    }
    const ok = await copyText(text)
    toast(ok ? `已复制本章 ${text.length.toLocaleString()} 字` : '复制失败，请手动选中正文复制', ok ? 'ok' : 'error')
  }

  const exportChapter = async (indent: IndentMode = 'strip') => {
    const r = await flush()
    if (r.status === 'conflict') {
      toast('这一章有冲突，先处理再导出', 'error')
      return
    }
    const body = chapterMd(
      { index: chapter.index, title: chapter.title, content: latest.current },
      { indent, tally: true, gap: paragap },
    )
    if (!normalizeBody(latest.current)) {
      toast('这一章还没有正文', 'error')
      return
    }
    const enc = new TextEncoder()
    const name = `第${chapter.index}章${chapter.title ? '-' + chapter.title.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 30) : ''}.md`
    downloadFile({ name, bytes: enc.encode(body), mime: 'text/markdown;charset=utf-8' })
    toast(
      indent === 'keep' ? '已导出本章（段首缩进按原样）'
        : indent === 'pad2' ? '已导出本章（每段补了两个全角空格）'
          : '已导出本章 Markdown',
      'ok',
    )
  }

  /** E-6：导出 Word（.docx）。交稿、内投、编辑批注都要它，纯文本和 md 交不出去。 */
  const exportWord = async () => {
    const r = await flush()
    if (r.status === 'conflict') {
      toast('这一章有冲突，先处理再导出', 'error')
      return
    }
    if (!normalizeBody(latest.current)) {
      toast('这一章还没有正文', 'error')
      return
    }
    try {
      const bytes = chapterDocx(
        { index: chapter.index, title: chapter.title, content: latest.current },
        /* docx 侧段首缩进由 styles 的 firstLineChars=200 统一处理，这里只决定要不要保留手打的全角空格 */
        { indent: 'strip' },
      )
      const name = `第${chapter.index}章${chapter.title ? '-' + chapter.title.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 30) : ''}.docx`
      downloadFile({
        name,
        bytes,
        mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      })
      toast('已导出本章 Word（宋体小四、1.5 倍行距、段首缩进两字）', 'ok')
    } catch (e) {
      toast(e instanceof Error ? `导出失败：${e.message}` : '导出失败', 'error')
    }
  }

  /**
   * 2026-12-20 补：整本导出 Word。原来只有「导出本章」，交稿要一章一个文件手拼。
   * 分期 bulkGet 读全本（1500 章一次性反序列化会把页面卡住一秒多），空章跳过，章间分页。
   */
  const exportBook = async () => {
    const r = await flush()
    if (r.status === 'conflict') {
      toast('这一章有冲突，先处理再导出', 'error')
      return
    }
    try {
      toast('正在拼全书…', 'ok')
      const pid = chapter.projectId
      const proj = await db.projects.get(pid)
      const ids = (await db.chapters.where('projectId').equals(pid).primaryKeys()) as number[]
      const rows: ChapterRow[] = []
      for (let i = 0; i < ids.length; i += 100) {
        const part = (await db.chapters.bulkGet(ids.slice(i, i + 100))) as (ChapterRow | undefined)[]
        for (const row of part) if (row) rows.push(row)
      }
      rows.sort((a, b) => a.index - b.index)
      const res = bookDocx(rows)
      if (!res.used) {
        toast('这本书还没有正文可导', 'error')
        return
      }
      const safe = (proj?.title ?? '全书').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40)
      downloadFile({
        name: `${safe || '全书'}.docx`,
        bytes: res.bytes,
        mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      })
      /* 小书别报到「0.0 MB」：不到 1 MB 就说 KB */
      const mb =
        res.bytes.length >= 1024 * 1024
          ? `${(res.bytes.length / 1024 / 1024).toFixed(1)} MB`
          : `${Math.max(1, Math.round(res.bytes.length / 1024))} KB`
      toast(
        res.skipped
          ? `已导出全书 ${res.used} 章（跳过 ${res.skipped} 个还没写的章），${mb}`
          : `已导出全书 ${res.used} 章，${mb}`,
        'ok',
      )
    } catch (e) {
      toast(e instanceof Error ? `导出失败：${e.message}` : '导出失败', 'error')
    }
  }

  const openHist = async () => {
    setConfirmId(null)
    setCompareId(null)
    setPairA(null)
    setPairB(null)
    setSnaps(await listSnapshots(chapter.id!))
    setClearArmed(false)
    setHistOpen(true)
  }

  const restoreSnap = async (s: SnapshotRow) => {
    if (!canEditRef.current) return // 只读身份不能恢复历史（那也是写库）
    // 恢复是整章换掉，同样是一次写库：别人在这期间写过这一章就先别动，
    // 否则点「回到 20:14 那一版」会把另一个窗口刚写的几百字直接抹掉。
    const row = await db.chapters.get(chapter.id!)
    const other = changedByOther(row, baseStamp.current, latest.current)
    if (other) {
      setConflict(other)
      setConfirmId(null)
      setHistOpen(false)
      toast('这一章刚在别处被改过，先处理下面的冲突再恢复', 'error')
      return
    }
    // 恢复本身也是一次改动：先把眼前这一版留住，点错了还回得来
    await snapshotChapter(chapter, latest.current, '恢复前')
    const at = Date.now()
    const before = latest.current
    latest.current = s.content
    try {
      await db.chapters.update(chapter.id!, { content: s.content, updatedAt: at, writtenAt: at })
    } catch (e) {
      latest.current = before
      toast(e instanceof Error ? `恢复失败：${e.message}` : '恢复失败', 'error')
      return
    }
    savedValue.current = s.content
    baseStamp.current = at
    undoStack.current = [] // 整章换了版本，之前的步骤没有落点
    redoStack.current = []
    undoBucket.current = null
    setText(s.content)
    setSavedAt(at)
    setConfirmId(null)
    setHistOpen(false)
    toast(`已回到 ${new Date(s.at).toLocaleString('zh-CN', { hour12: false })} 那一版`)
  }

  /** 历史版 vs 当前版的段落对照；依赖 text，对照时继续打字也要跟着变 */
  const compareSnap = compareId == null ? null : snaps.find((s) => s.id === compareId) ?? null
  const compareRows = useMemo(
    () => (compareSnap ? diffText(compareSnap.content, text) : []),
    [compareSnap, text],
  )
  const compareSummary = summarizeDiff(compareRows)
  /** 任选两版对照：按 at 自动定向，旧 → 新。两版都选了才算 */
  const snapA = pairA == null ? null : snaps.find((s) => s.id === pairA) ?? null
  const snapB = pairB == null ? null : snaps.find((s) => s.id === pairB) ?? null
  const pairDiff = useMemo(
    () =>
      snapA && snapB
        ? diffTwoVersions(
            { id: snapA.id!, at: snapA.at, content: snapA.content },
            { id: snapB.id!, at: snapB.at, content: snapB.content },
          )
        : null,
    [snapA, snapB],
  )

  useEffect(() => {
    // 切页/切标签/关窗口时，把还没落盘的字写回去
    return registerFlusher(flush)
  }, [])

  /** Alt + ← / → 翻章（先落盘再走）；Ctrl/⌘ + S 由 Layout 的快捷键转进来 */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.metaKey || e.ctrlKey) return
      if (e.key === 'ArrowLeft' && hasPrev) {
        e.preventDefault()
        // 先写回再切，别把最后一句留在内存里
        void flush().then(onPrev)
      } else if (e.key === 'ArrowRight' && hasNext) {
        e.preventDefault()
        void flush().then(onNext)
      }
    }
    window.addEventListener('keydown', onKey)
    // Ctrl+S 由 Layout 统一派发，这里只负责回答「到底存没存上」
    const unregister = registerSaveHandler(() => flush({ reason: '手动保存前' }))
    return () => {
      window.removeEventListener('keydown', onKey)
      unregister()
    }
  }, [flush, hasPrev, hasNext, onPrev, onNext])

  /** 专注下按 Esc 退出：不用再去右上角找按钮 */
  /**
   * dir 1 往后、-1 往前、0 只算命中数（输入框打字时用，绝不抢焦点）。
   * 滚动位置用镜像 div 精确量，不用「字符比例 × scrollHeight」——中文段落换行会让比例失真。
   */
  const findStep = (term: string, dir: 1 | -1 | 0, focusEditor = true) => {
    const el = document.getElementById('manuscript-body') as HTMLTextAreaElement | null
    if (!el || !term) {
      setFindHit(null)
      setFindRange(null)
      return
    }
    const hits: number[] = []
    let at = el.value.indexOf(term)
    while (at >= 0) {
      hits.push(at)
      at = el.value.indexOf(term, at + term.length)
    }
    if (!hits.length) {
      setFindHit({ total: 0, nth: 0 })
      setFindRange(null)
      return
    }
    const caret = dir === 0 ? -1 : dir === 1 ? (el.selectionEnd ?? 0) : (el.selectionStart ?? 0) - 1
    let idx = 0
    if (dir !== -1) {
      const i = hits.findIndex((h) => h > caret)
      idx = i === -1 ? 0 : i
    } else {
      let i = -1
      for (let k = hits.length - 1; k >= 0; k--) {
        if (hits[k] < caret) {
          i = k
          break
        }
      }
      idx = i === -1 ? hits.length - 1 : i
    }
    if (focusEditor) el.focus()
    el.setSelectionRange(hits[idx], hits[idx] + term.length)
    /* 输入时不抢焦点（抢了只能打一个字），但一定要滚过去：只画底纹不滚，用户看不到命中在哪一行 */
    scrollTextareaTo(el, hits[idx])
    setFindHit({ total: hits.length, nth: idx + 1 })
    setFindRange({ start: hits[idx], end: hits[idx] + term.length, term })
  }

  /**
   * 把新文本当成一次「用户编辑」提交：压撤销、清重做、走 20ms 落库，
   * 和打字走完全同一条路 —— 这样 Ctrl+Z、冲突判定、字数、底纹全都不用另写一套。
   */
  const commitReplace = (next: string, caret: number, prev: string) => {
    pushUndo(prev, caret)
    undoBucket.current = null
    redoStack.current = []
    latest.current = next
    setText(next)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, 20)
  }

  /** 替换当前这一处（光标不在命中上就先跳到下一处）。光标随后落在下一个命中上。 */
  const replaceOne = () => {
    if (!canEditRef.current) {
      toast(`当前身份「${role}」不能改正文`, 'error')
      return
    }
    const el = bodyEl()
    if (!el || !findTerm) return
    const selStart = el.selectionStart ?? 0
    const selEnd = el.selectionEnd ?? 0
    const onHit = el.value.slice(selStart, selEnd) === findTerm
    const start = onHit ? selStart : nextHit(el.value, findTerm, selStart)
    if (start < 0) {
      toast(`这一章没有「${findTerm}」`, 'error')
      return
    }
    const out = replaceAt(el.value, start, findTerm, replTerm)
    if (!out.count) return
    commitReplace(out.text, start, el.value)
    // 等 React 把新值提交到 textarea 再找下一处，否则找的还是旧文本
    requestAnimationFrame(() => {
      bodyEl()?.setSelectionRange(out.lastAt, out.lastAt)
      findStep(findTerm, 1)
    })
  }

  /** 本章全部替换：一次压一步撤销，Ctrl+Z 能整批退回 */
  const replaceAllHere = () => {
    if (!canEditRef.current) {
      toast(`当前身份「${role}」不能改正文`, 'error')
      return
    }
    const el = bodyEl()
    if (!el || !findTerm) return
    const out = replaceAllIn(el.value, findTerm, replTerm)
    if (!out.count) {
      toast(`这一章没有「${findTerm}」`, 'error')
      return
    }
    commitReplace(out.text, out.lastAt, el.value)
    setFindHit({ total: 0, nth: 0 })
    setFindRange(null)
    toast(replTerm ? `本章已替换 ${out.count} 处` : `本章已删除 ${out.count} 处「${findTerm}」`, 'ok')
  }

  /** 本卷 / 全书要动哪些章：卷是按章号区间认领的（见 VolumeRow.fromChapter），没归卷就不让选本卷 */
  const batchTargets = async (): Promise<{ ids: number[]; label: string } | null> => {
    const briefs = await chapterMetaOf(chapter.projectId)
    if (replScope === 'book') return { ids: briefs.map((b) => b.chapterId), label: '全书' }
    const vols = await db.volumes.where('projectId').equals(chapter.projectId).toArray()
    const vol = vols.find(
      (v) => v.fromChapter != null && v.toChapter != null
        && chapter.index >= v.fromChapter && chapter.index <= v.toChapter,
    )
    if (!vol) {
      toast('这一章还没归到任何一卷，先到本卷规划里填上章号区间', 'error')
      return null
    }
    const ids = briefs
      .filter((b) => b.index >= (vol.fromChapter as number) && b.index <= (vol.toChapter as number))
      .map((b) => b.chapterId)
    return { ids, label: `第 ${vol.index} 卷` }
  }

  /** 第一步：只扫不写，把「几章、几处」摆到作者面前 */
  const scanBatch = async () => {
    if (!canEditRef.current) {
      toast(`当前身份「${role}」不能改正文`, 'error')
      return
    }
    if (!findTerm) return
    await flush()
    const scope = await batchTargets()
    if (!scope) return
    if (!scope.ids.length) {
      toast('这个范围里还没有章节', 'error')
      return
    }
    batchCancel.current = false
    setBatchArm(false)
    setBatch({ phase: 'scan', label: scope.label, ids: scope.ids, done: 0, total: scope.ids.length, hits: 0, chapters: 0 })
    const r = await scanReplace(scope.ids, findTerm, {
      onProgress: (p) => setBatch((b) => (b ? { ...b, ...p } : b)),
      shouldCancel: () => batchCancel.current,
    })
    setBatch((b) => (b ? { ...b, phase: b.canceled ? 'done' : 'confirm', hits: r.hits, chapters: r.chapters, canceled: r.canceled } : b))
  }

  /** 第二步：逐章留底 + 改正文（一章一个事务，见 lib/batchReplace.ts 顶部说明） */
  const runBatch = async () => {
    const b = batch
    if (!b) return
    batchCancel.current = false
    setBatchArm(false)
    setBatch({ ...b, phase: 'run', done: 0, hits: 0, chapters: 0 })
    const r = await applyReplace(b.ids, findTerm, replTerm, {
      onProgress: (pg) => setBatch((cur) => (cur ? { ...cur, ...pg } : cur)),
      shouldCancel: () => batchCancel.current,
    })
    // 当前这一章可能也被改了：编辑器要跟着换，否则下一次 flush 会把刚替换的内容盖回去
    const fresh = await db.chapters.get(chapter.id!)
    if (fresh && (fresh.content ?? '') !== latest.current) {
      latest.current = fresh.content ?? ''
      savedValue.current = fresh.content ?? ''
      baseStamp.current = fresh.updatedAt
      setText(fresh.content ?? '')
      setSavedAt(fresh.updatedAt)
    }
    setBatch({ ...b, phase: 'done', hits: r.hits, chapters: r.chapters, canceled: r.canceled, failed: r.failed, taken: r.taken })
    setFindHit({ total: 0, nth: 0 })
    setFindRange(null)
    toast(
      r.canceled ? `已停下：改了 ${r.chapters} 章 ${r.hits} 处` : `${b.label}已替换 ${r.hits} 处，涉及 ${r.chapters} 章`,
      'ok',
    )
  }

  /** 整批退回：按每章那条「批量替换前」快照还原 */
  const undoBatch = async () => {
    const b = batch
    if (!b?.taken?.length) return
    const r = await revertReplace(b.taken)
    const fresh = await db.chapters.get(chapter.id!)
    if (fresh) {
      latest.current = fresh.content ?? ''
      savedValue.current = fresh.content ?? ''
      baseStamp.current = fresh.updatedAt
      setText(fresh.content ?? '')
      setSavedAt(fresh.updatedAt)
    }
    setBatch(null)
    toast(r.failed ? `已退回 ${r.restored} 章，${r.failed} 章没找到留底` : `已把 ${r.restored} 章退回替换前`, 'ok')
  }

  useEffect(() => {
    if (!zen) return
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
      onZen?.(false)
    }
    window.addEventListener('keydown', onEsc)
    return () => window.removeEventListener('keydown', onEsc)
  }, [zen, onZen])

  /** Ctrl/⌘+F 开文内查找；Esc 先关面板和查找条，再交给专注模式那个监听 */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey
      if (mod && (e.key === 'f' || e.key === 'F')) {
        e.preventDefault()
        setFindOpen(true)
        requestAnimationFrame(() => document.getElementById('nf-find')?.focus())
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [findOpen])

  // 另一个标签页改了同一章：自己没未保存内容就跟过去，有就交给冲突条处理
  useEffect(() => {
    if (chapter.updatedAt === baseStamp.current) return
    // 内容和自己手里的一样 = 自己刚才那次写的回声，只把基准追平
    if (chapter.content === latest.current) {
      savedValue.current = chapter.content
      baseStamp.current = chapter.updatedAt
      return
    }
    if (latest.current !== savedValue.current) {
      setConflict((c) => c ?? { theirs: chapter.content, at: chapter.updatedAt })
      return
    }
    latest.current = chapter.content
    savedValue.current = chapter.content
    baseStamp.current = chapter.updatedAt
    setText(chapter.content)
    // 时间线已经被别人的一版截断了：栈里那些「跟随之前」的快照再退回去，
    // 就是把对方刚写的字盖掉（实测过：一个 Ctrl+Z 吃掉另一个窗口整段）。
    undoStack.current = []
    redoStack.current = []
    undoBucket.current = null
  }, [chapter.content, chapter.updatedAt])

  useEffect(() => {
    return () => {
      window.clearTimeout(timer.current)
      if (latest.current === savedValue.current) return
      const mine = latest.current
      // 关页/崩溃时 IndexedDB 的写来得及的概率很低，先同步塞一份进 localStorage。
      writeRescue(chapter.id!, mine, 'unload')
      // 原先这里手写了一次 db.chapters.update：没有状态联动、没有 writtenAt、没有快照，
      // 还和 registerFlusher 的 flush 在 pagehide 时双路并发。统一走 flush 一个出口。
      void flush()
    }
    // flush 是稳定语义（用 ref 读最新值），只在换章时重建
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapter.id])

  const onChange = (v: string, isComposing = false) => {
    if (!canEditRef.current) return // readOnly 之外的最后一道闸：任何来源的改动都不落库
    // 组合中：半成品拼音不进撤销栈、不写库，显示要跟上
    if (isComposing) {
      setText(v)
      latest.current = v
      return
    }
    const prev = latest.current
    if (prev !== v) {
      const now = Date.now()
      const moved = Math.abs(v.length - prev.length)
      const b = undoBucket.current
      // 同一个「输入节拍」里的连续改动并成一步：600ms 内、且这条还没并满 30 字
      if (b && now - b.at < UNDO_MERGE_MS && b.chars + moved <= UNDO_MERGE_CHARS) {
        b.at = now
        b.chars += moved
      } else {
        pushUndo(prev, bodyEl()?.selectionStart ?? 0, moved)
      }
      // 打了新字，之前撤掉的那条重做线就作废了（和编辑器的惯例一致）
      redoStack.current = []
    }
    setText(v)
    latest.current = v
    window.clearTimeout(timer.current)
    // 20ms：落库本身只要 2~3ms，压到 20ms 后「最后按键→库里可见」中位数 40ms（原 250ms 时 417ms）；
    // 断电最多丢半句话，切章/切标签/关页另有一路立刻 flush
    timer.current = window.setTimeout(flush, 20)
  }

  /**
   * Ctrl/Cmd+Z：从自己的栈里退一步；Shift+Z 仍交给浏览器。
   *
   * 原来这里先 pop、再 await 一次库、最后才 setText，await 期间连按第二次 Z 或两个
   * 异步交错完成，会丢步/多退/栈序错乱。现在改为「同步提交 + 统一 flush」：
   * 键盘事件里一次性把文本/双栈/光标全部落地，写库交给 flush 那套已经做好的
   * updatedAt 冲突判定——冲突时红条出现、正文一个字不写，语义不变但没有竞态窗口。
   */
  const onUndo = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!canEditRef.current) return // 只读身份连快捷键都不许改
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 'z') return
    const snap = undoStack.current.pop()
    if (!snap) return
    e.preventDefault()
    undoBucket.current = null // 撤销之后是新的节拍，别让下一段输入并进这一条
    // 撤掉的这一步要能重做：把眼前的文本压进重做栈
    redoStack.current.push({ text: latest.current, caret: bodyEl()?.selectionStart ?? 0 })
    if (redoStack.current.length > UNDO_LIMIT) redoStack.current.shift()
    latest.current = snap.text
    setText(snap.text)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, 20)
    requestAnimationFrame(() => bodyEl()?.setSelectionRange(snap.caret, snap.caret))
  }

  /** Ctrl/Cmd+Shift+Z 或 Ctrl/Cmd+Y：重做一步；与撤销同样走同步提交 + flush */
  const onRedo = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!canEditRef.current) return
    const k = e.key.toLowerCase()
    const hit = (e.ctrlKey || e.metaKey) && !e.altKey && (k === 'y' || (k === 'z' && e.shiftKey))
    if (!hit) return
    const snap = redoStack.current.pop()
    if (!snap) return
    e.preventDefault()
    undoBucket.current = null
    undoStack.current.push({ text: latest.current, caret: bodyEl()?.selectionStart ?? 0 })
    if (undoStack.current.length > UNDO_LIMIT) undoStack.current.shift()
    latest.current = snap.text
    setText(snap.text)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, 20)
    requestAnimationFrame(() => bodyEl()?.setSelectionRange(snap.caret, snap.caret))
  }

  const words = useMemo(() => countWords(text), [text])
  /** 「这次坐下来写了多少」：进这一章时的字数为基线，切章由 key 重置。不算到全书，也不落库 */
  const [baseline] = useState(() => countWords(chapter.content))
  /** 会话起点：进这一章那一刻。切章由 key 重置，和 baseline 同一条时间线 */
  const [sessionStart] = useState(() => Date.now())
  const [sessionNow, setSessionNow] = useState(() => Date.now())
  // 每 30 秒跳一次就够，别跟着每个字重渲染；只在有会话时跑
  useEffect(() => {
    const t = window.setInterval(() => setSessionNow(Date.now()), 30_000)
    return () => window.clearInterval(t)
  }, [])
  const sessionDelta = words - baseline
  const sessionElapsed = Math.max(0, sessionNow - sessionStart)
  const sessionSpeed = charsPerMinute(Math.max(0, sessionDelta), sessionElapsed)
  /** 原始百分比用于判断超标；显示/进度条的宽度才 clamp 到 100 */
  // 「本次已存」可能是 null（刚打开这一章、这一轮还没写过），但库里有 updatedAt。
  // 底栏显示「未改动」会让作者以为没保存过；这里只影响显示，不动 savedAt 的语义
  // （它一旦被填上就会去推全局保存状态，不该由「打开页面」触发）。
  const shownSavedAt = savedAt ?? (chapter.updatedAt || null)
  const goal = goalReading(words, chapter.wordTarget)
  const rawPct = goal.rawPct
  const pct = goal.barPct

  /** 第一次写到目标字数弹一次：不用一直低头看底栏那个百分比 */
  const hitRef = useRef(false)
  useEffect(() => {
    if (!chapter.wordTarget || hitRef.current) return
    if (words < chapter.wordTarget || words <= baseline) return
    hitRef.current = true
    toast(`本章到目标了：${words.toLocaleString()} / ${chapter.wordTarget.toLocaleString()} 字`, 'ok')
  }, [words, chapter.wordTarget, baseline])

  /** 这一章该埋/该收的伏笔：写到一半才想起来「我第 12 章答应过要收」是最常见的翻车方式 */
  const fores = useLiveQuery(
    () => db.foreshadows.where('projectId').equals(chapter.projectId).toArray(),
    [chapter.projectId, chapter.index],
  )
  const plantHere = (fores ?? []).filter((f) => f.plantChapter === chapter.index).length
  const collectHere = (fores ?? []).filter((f) => f.planChapter === chapter.index && !f.resolved).length
  const openAll = (fores ?? []).filter((f) => !f.resolved).length

  /**
   * 右侧随查栏：写到一半想确认「这人叫什么来着」「这词第一次怎么解释的」，
   * 不该让人切页面。这里按当前正文实时匹配，只读、不改任何数据。
   */
  const people = useLiveQuery(
    () => db.characters.where('projectId').equals(chapter.projectId).toArray(),
    [chapter.projectId],
  )
  /* 「上一次出场」从 settingRefs 里读（设定页扫出来的引用索引），这里不重扫全书：
     1500 章重扫一次几百毫秒，而这只是随查栏里一行小字。索引没建就空着，绝不卡输入。 */
  const lastSeen = useLiveQuery(
    () => lastSeenMap(chapter.projectId, chapter.index),
    [chapter.projectId, chapter.index],
    new Map<number, number>(),
  )
  /* 索引没建时，进页 8 秒后空闲补一次；已经建过就直接返回（只查 count） */
  useEffect(() => {
    if (lastSeen && lastSeen.size > 0) return
    const t = setTimeout(() => {
      void ensureSettingRefs(chapter.projectId)
    }, 8000)
    return () => clearTimeout(t)
  }, [chapter.projectId, chapter.index, lastSeen])
  const terms = useLiveQuery(
    () => db.terms.where('projectId').equals(chapter.projectId).toArray(),
    [chapter.projectId],
  )
  /* 第13项：随查是可停靠的右侧窄栏。窄窗口默认收起，避免一进来正文只剩一条；
     显式偏好优先——用户手动开过之后，切章/重进都保持他的选择。 */
  /* 阈值从 1280 提到 1440：1280 就是 Tauri 默认窗口，开着随查纸面只剩 508px（34 字/行）；
     1440 下开着也有 600px（40 字/行）。窄窗口想要随查，点一下「随查」就行，不必默认塞给你。 */
  const [asideOn, setAsideOn] = useState(() => window.innerWidth >= 1440 && safeGet('nf:aside') !== '0')
  /** 随查栏宽度：左缘可拖拽，240–460px，偏好存本机 */
  const [asideWidth, setAsideWidth] = useState(() => Math.max(240, Math.min(460, safeNum('nf:aside-w', 272))))
  const asideDrag = useRef<{ x: number; w: number } | null>(null)
  const onAsideDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    asideDrag.current = { x: e.clientX, w: asideWidth }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onAsideDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = asideDrag.current
    if (!d) return
    setAsideWidth(Math.max(240, Math.min(460, d.w - (e.clientX - d.x))))
  }
  const onAsideDragEnd = () => {
    if (!asideDrag.current) return
    asideDrag.current = null
    safeSet('nf:aside-w', String(asideWidth))
  }
  /* 宽度协商（第 3 批 3-1）：能不能开随查，不能看「开了之后挤成什么样」——
     一收起纸面就变宽、又该打开，会来回抖。这里量外层容器总宽（与随查开关无关），
     按「假设打开、纸面还剩多少」判断：不足 620px（约 40 字/行）就临时收起。
     只影响这一次显示，不改 nf:aside 偏好：窗口拉宽、或收起章节列表，自动回来。 */
  const [workW, setWorkW] = useState(0)
  const workRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const el = workRef.current
    if (!el) return
    const sync = () => setWorkW(Math.round(el.getBoundingClientRect().width))
    const ro = new ResizeObserver(sync)
    ro.observe(el)
    sync()
    return () => ro.disconnect()
  }, [])
  /* 判据用「正文列宽」而不是「纸面宽」：纸面有栏宽上限（约 600px），
     窗口拉到 2000 也还是 600，永远达不到 620 —— 拿它判断会导致随查永远开不起来。 */
  /* 打开随查后正文列至少留这么多：低于 540（约 34 字/行）就别开了。
     原来卡 620（40 字/行）——等于在 1280 这个 Tauri 默认窗口下随查永远开不了，
     一个功能被阈值砍掉半边。现在把「栏宽」也当变量：窄窗口自动压到 240 再判断能不能塞。 */
  const FIT_MIN = 540
  const ASIDE_MIN = 240
  /** 最多能给随查多少（正文先占 540） */
  const room = workW > 0 ? workW - FIT_MIN : Number.POSITIVE_INFINITY
  /** 这次实际用多宽：偏好的宽度与「能给的」取小，下限 240 */
  const asideFit = Math.min(Math.max(ASIDE_MIN, asideWidth), Math.max(ASIDE_MIN, room))
  /** 这个窗口开不了随查（连 240 都腾不出来） */
  const canOpen = room >= ASIDE_MIN
  const asideNarrow = !!asideOn && !canOpen
  const asideShown = !!asideOn && !zen && !asideNarrow
  /** 底栏实际可用宽：开着随查时要把栏宽减掉，不能只看窗口（R2-2） */
  const footW = (workW || window.innerWidth) - (asideShown ? asideFit : 0)
  const footTight = workW > 0 && footW < 620
  /* 窄窗点「随查」的诚实反馈（3-1 遗留）：
     原来点了只会亮灯、栏不出现，作者以为坏了。现在这种「开了也看不见」的点击
     不改偏好、不亮灯，只在工具条下给一条 1.8 秒提示，说清怎么才能用上。
     1.8 秒是按「中文约 15 字/秒」估的可读时长，不是随手定的 1.2。 */
  const wouldNarrow = workW > 0 && !canOpen
  const [asideHint, setAsideHint] = useState<string | null>(null)
  const asideHintTimer = useRef<number | null>(null)
  const flashAsideHint = () => {
    setAsideHint(
      `窗口太窄：开随查要给正文留 540px，这里只有 ${Math.max(0, workW)}px。拉宽窗口，或收起左侧章节列表再来。`,
    )
    if (asideHintTimer.current) window.clearTimeout(asideHintTimer.current)
    asideHintTimer.current = window.setTimeout(() => setAsideHint(null), 1800)
  }
  useEffect(
    () => () => {
      if (asideHintTimer.current) window.clearTimeout(asideHintTimer.current)
    },
    [],
  )
  /* 随查不需要跟着每个键走：每敲一个字就把人物、词条、数值各扫一遍全文，
     9000 字 × N 个实体是这一页最贵的一步。用一份 300ms 防抖后的正文去匹配，
     打字时右栏慢半拍，编辑器不受影响。 */
  const [scanText, setScanText] = useState(text)
  useEffect(() => {
    if (scanText === text) return
    const t = window.setTimeout(() => setScanText(text), 300)
    return () => window.clearTimeout(t)
  }, [text, scanText])
  /* ── 第 10 批 E-1：朗读校对 ──────────────────────────────── */
  const [ttsOpen, setTtsOpen] = useState(false)
  const [ttsRate, setTtsRate] = useState<TtsRate>(() => normalizeRate(safeGet('nf:tts-rate')))
  const [ttsAt, setTtsAt] = useState(-1)
  const [ttsPlaying, setTtsPlaying] = useState(false)
  /** 合章会动回收站，必须先 arm 一次：点一下变「确认合并（含第 N 章）」，再点才动手 */
  const [mergeArm, setMergeArm] = useState(false)
  const [zhVoices, setZhVoices] = useState<SpeechSynthesisVoice[]>([])
  const ttsSentences = useMemo(() => splitSentences(scanText), [scanText])
  const voiceOk = zhVoices.length > 0
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
    const ss = window.speechSynthesis
    const load = () => {
      const zh = ss.getVoices().filter((v) => /^zh/i.test(v.lang))
      if (zh.length) setZhVoices(zh)
      return zh.length
    }
    load()
    ss.addEventListener('voiceschanged', load)
    /* 这是「朗读点了没反应」的真正原因：Edge / WebView2 首次 getVoices() 给空数组，
       过一秒才填上，而 voiceschanged 实测并不一定派发。没有这条轮询，
       zhVoices 永远是空的，朗读按钮就一直灰着。 */
    let tries = 0
    const timer = window.setInterval(() => {
      tries += 1
      if (load() || tries > 12) window.clearInterval(timer)
    }, 250)
    return () => {
      window.clearInterval(timer)
      ss.removeEventListener('voiceschanged', load)
    }
  }, [])
  const ttsStop = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel()
    setTtsPlaying(false)
    setTtsAt(-1)
  }, [])
  /** Esc 逐层关闭（R2-5）：查找 → 朗读 → 排版，一次只关一层。
   *  原来只处理查找条，Aa 排版面板与朗读条开着时按 Esc 完全没反应，两块面板还能同时堆在纸面上
   *  （1280 实测吃掉 216px，960 直接把纸面压到 240px 的底线）。放在这里是因为要调 ttsStop，
   *  而它在上面那个 effect 之后才声明（提前引用会撞 TDZ）。 */
  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      /* 有模态弹层开着时这一下 Esc 归弹层 */
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
      if (findOpen) {
        setFindOpen(false)
        setFindTerm('')
        setFindHit(null)
      } else if (ttsOpen) {
        ttsStop()
        setTtsOpen(false)
      } else if (typeOpen) {
        setTypeOpen(false)
      }
    }
    window.addEventListener('keydown', onEsc)
    return () => window.removeEventListener('keydown', onEsc)
  }, [findOpen, ttsOpen, typeOpen, ttsStop])

  /* 一句读完再排下一句，不用引擎自己的队列：要「读到哪句就标哪句」，
     整段一起塞进队列就没有逐句回调了。 */
  const ttsRun = useCallback(
    (from: number) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        toast('这台机器不支持朗读', 'error')
        return
      }
      const list = ttsSentences
      if (!list.length) {
        toast('这一章还没有正文', 'error')
        return
      }
      /* 不拿 zhVoices 当门：列表为空也可能真能读（系统默认语音），
         拦住就变成「朗读没用」。让它先读，读不出来再由 onstart 超时兜底。 */
      window.speechSynthesis.cancel()
      let i = Math.max(0, Math.min(from, list.length - 1))
      setTtsPlaying(true)
      const next = () => {
        if (i >= list.length) {
          setTtsPlaying(false)
          setTtsAt(-1)
          return
        }
        const s = list[i]
        setTtsAt(i)
        const u = new SpeechSynthesisUtterance(s.text.replace(/\n+/g, ' ').trim())
        u.lang = 'zh-CN'
        if (zhVoices[0]) u.voice = zhVoices[0]
        u.rate = ttsRate
        let started = false
        u.onstart = () => { started = true }
        u.onend = () => {
          started = true
          i += 1
          next()
        }
        u.onerror = () => {
          setTtsPlaying(false)
          setTtsAt(-1)
        }
        window.speechSynthesis.speak(u)
        /* 4 秒没开口也没报错：多半是系统没装中文语音（WebView2 会静默失败，
           连 onerror 都不给）。这时候给一句照得做的提示，而不是让按钮永远灰着。 */
        window.setTimeout(() => {
          if (started || !ttsAlive.current) return
          setTtsPlaying(false)
          setTtsAt(-1)
          toast('系统没读出声音：设置 → 时间和语言 → 语音，装一个中文语音包再试', 'error')
          window.speechSynthesis.cancel()
        }, 4000)
      }
      next()
    },
    [ttsSentences, ttsRate, zhVoices],
  )
  /* 一边读一边改：句子下标是按当前正文算的，正文一变就得停，
     否则底纹会标到已经不是那一句的地方 —— 宁可停，也不给错位置。 */
  const ttsAlive = useRef(false)
  ttsAlive.current = ttsPlaying
  const ttsScanRef = useRef(scanText)
  useEffect(() => {
    if (ttsScanRef.current === scanText) return
    ttsScanRef.current = scanText
    if (ttsAlive.current) ttsStop()
  }, [scanText, ttsStop])
  /* 换章就闭嘴：上一章的朗读跟到下一章是最容易漏的一处 */
  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel()
    }
  }, [chapter.id])

  /* ── 第 10 批 E-2：上一章最后三段（只读一章一行，不扫全书） ── */
  const prevPeek = useLiveQuery(async () => {
    if (chapter.index <= 1) return null
    const meta = await db.chapterMeta
      .where('index')
      .equals(chapter.index - 1)
      .filter((r) => r.projectId === chapter.projectId)
      .first()
    if (!meta) return null
    const row = await db.chapters.get(meta.chapterId)
    if (!row || !row.content) return null
    const paras = normalizeBody(row.content, 'strip').split('\n\n').filter(Boolean)
    if (!paras.length) return null
    return {
      index: row.index,
      title: row.title ?? '',
      tail: paras.slice(-3).map((p) => (p.length > 160 ? p.slice(0, 160) + '…' : p)),
      content: row.content,
    }
  }, [chapter.projectId, chapter.index])

  /* ── 第 10 批 E-8：今日字数，与顶栏同一个数（opsDaily + 日更目标） ── */
  /* 跨零点要自己归零：这台机器可能开着正文页熬夜写。定时器已抽到 lib/useDayKey，与顶栏共用一份口径。 */
  const dayKey = useDayKey(60_000)
  const todayRow = useLiveQuery(async () => {
    const rows = await db.opsDaily.where('projectId').equals(chapter.projectId).toArray()
    const words = rows.filter((r) => r.date === dayKey).reduce((n, r) => n + (r.words || 0), 0)
    const p = await db.projects.get(chapter.projectId)
    return { words, goal: p?.dailyWords ?? 0 }
  }, [chapter.projectId, dayKey])
  const today = todayRow ?? { words: 0, goal: 0 }

  /* ── 第 10 批 E-5：区间带 ──
     区间读「本章目标」的 0.8–1.6 倍，不再写死 2000–4000：
     单章目标设成 6000 的书，写 4000 字不该被判「偏短」，写 6000 也不该被判「偏长」。
     目标条回答「离我的目标多远」，区间带回答「这本书的一章算不算写完」，两件事仍然分开。 */
  const bandTarget = chapterWordsFallback(chapter.wordTarget ?? 0)
  const band = wordBand(words, Math.round(bandTarget * 0.8), Math.round(bandTarget * 1.6))

  /* ── 第 10 批 E-4：章末自检 5 项 ── */
  const selfChecks = useMemo(
    () =>
      chapterSelfCheck({
        content: scanText,
        hookType: chapter.hookType,
        pleasureType: chapter.pleasureType,
        prevContent: prevPeek?.content,
      }),
    [scanText, chapter.hookType, chapter.pleasureType, prevPeek],
  )
  const warnChecks = warnCount(selfChecks)

  /* ── 第 10 批 E-3：语气样本按名字缓存，正文变了才重扫 ── */
  const voiceCache = useMemo(() => new Map<string, string[]>(), [scanText])
  const voiceOf = (name: string): string[] => {
    const hit = voiceCache.get(name)
    if (hit) return hit
    const got = voiceSamples(scanText, name)
    voiceCache.set(name, got)
    return got
  }

  /* ── 第 10 批 E-7：同章占用心跳 ── */
  const me = safeGet('nf:sync-user') ?? ''
  const [othersEditing, setOthersEditing] = useState<string[]>([])
  useEffect(() => {
    if (!chapter.id || !me) return
    const key = presenceKey(chapter.projectId, chapter.id)
    const tick = () => {
      beat(key, me)
      setOthersEditing(othersHere(key, me))
    }
    tick()
    const timer = window.setInterval(tick, PRESENCE_BEAT)
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === key) setOthersEditing(othersHere(key, me))
    }
    window.addEventListener('storage', onStorage)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('storage', onStorage)
      leave(key, me)
    }
  }, [chapter.id, chapter.projectId, me])

  /** 自检里点一条：把光标挪过去并滚到那一行 */
  const gotoOffset = (at: number) => {
    const el = bodyEl()
    if (!el) return
    const len = el.value.length
    const start = Math.max(0, Math.min(at, len))
    el.focus()
    el.setSelectionRange(start, Math.min(len, start + 1))
    scrollTextareaTo(el, start)
  }
  const roleName = useRole()
  /* 底纹层宽度必须等于 textarea 的**内容宽**（clientWidth，不含滚动条）：
     差一个滚动条的宽度，换行点就挪一个字，底纹会整段错位。 */
  const hlRef = useRef<HTMLDivElement | null>(null)
  const [hlW, setHlW] = useState(0)
  const markOn = markPref === 'on' || (markPref === 'review' && roleName !== '作者')
  /** 滚动跟随：直接改 transform，不进 state —— 每帧 setState 会把打字拖慢 */
  const hlScroll = () => {
    const el = bodyEl()
    const box = hlRef.current
    if (el && box) box.style.transform = `translateY(${-el.scrollTop}px)`
  }
  const bands = useMemo<Band[]>(() => {
    const out: Band[] = []
    if (markOn) {
      for (const a of annotations ?? []) {
        if (!a.id) continue
        // 锚点漂了就别装作对得上：虚线画出来，作者自己判断这句话还对不对
        out.push({
          start: a.start,
          end: a.end,
          tone: anchorAlive(latest.current, a) ? 'ann' : 'ann-drift',
          key: String(a.id),
        })
      }
      if (findRange) out.push({ start: findRange.start, end: findRange.end, tone: 'find', key: 'find' })
    }
    /* 朗读那一句不归「标记」开关管：那是正在读的位置，不是批注。
       关掉标记也照样要看见读到哪儿。 */
    const ttsCur = ttsAt >= 0 ? ttsSentences[ttsAt] : null
    if (ttsCur) out.push({ start: ttsCur.start, end: ttsCur.end, tone: 'speak', key: 'speak' })
    return out
  }, [annotations, findRange, markOn, ttsAt, ttsSentences])
  /* 用防抖后的 scanText 而不是 text：底纹慢半拍（300ms）没关系，
     每个键都重渲几千个字符的镜像层才是真的卡。 */
  const segs = useMemo(() => (bands.length ? segmentText(scanText, bands) : []), [scanText, bands])
  useEffect(() => {
    const el = bodyEl()
    if (!el) return
    const sync = () => {
      setHlW(el.clientWidth)
      hlScroll()
    }
    const ro = new ResizeObserver(sync)
    ro.observe(el)
    sync()
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    hlScroll()
  }, [segs])
  /* 改完那个词就撤底纹：区间还在原文里才留，还留着一条指向已删文字的底纹是骗人 */
  useEffect(() => {
    if (!findRange) return
    if (scanText.slice(findRange.start, findRange.end) !== findRange.term) setFindRange(null)
  }, [scanText, findRange])
  const hitPeople = useMemo(
    () =>
      (people ?? []).filter(
        (p) => p.name && (scanText.includes(p.name) || (p.aliases ?? []).some((x) => x && scanText.includes(x))),
      ),
    [people, scanText],
  )
  // 别名也算「这一章提到了它」：正文里常写绰号、简称，只认正名会漏掉一半
  const hitTerms = useMemo(
    () =>
      (terms ?? []).filter(
        (t) => t.name && (scanText.includes(t.name) || (t.aliases ?? []).some((x) => x && scanText.includes(x))),
      ),
    [terms, scanText],
  )
  const chapterFores = useMemo(
    () => (fores ?? []).filter((f) => f.plantChapter === chapter.index || f.planChapter === chapter.index),
    [fores, chapter.index],
  )
  /* 工具条徽标已经报了「本章该埋 / 该收」的条数，随查卡不再重复计数；
     收完的条目也不再占位置——那是「待办」，不是「日志」。 */
  const openFores = useMemo(() => chapterFores.filter((f) => !f.resolved), [chapterFores])

  /** 数值登记：正文里写到「灵石」时，旁边直接给出登记的数是 100 枚 */
  const facts = useLiveQuery(
    () => db.numericFacts.where('projectId').equals(chapter.projectId).toArray(),
    [chapter.projectId],
  )
  const hitFacts = useMemo(() => (facts ?? []).filter((f) => f.name && scanText.includes(f.name)), [facts, scanText])
  /** 能力约束：这条规则是「出现 A 就不许出现 B」，写到 A 的时候最容易踩 B */
  const rules = useLiveQuery(
    () => db.constraints.where('projectId').equals(chapter.projectId).toArray(),
    [chapter.projectId],
  )
  const liveRules = (rules ?? []).filter((r) => r.enabled)

  /* 折叠态（9-4）：记「哪些卡收起来了」。第一次进正文页默认收起「写作纪律」——
     那是核对时才看的东西，常驻会把「写到的人」和「本章伏笔」挤出第一屏。
     素材卡也默认收起：1.1MB 索引，展开才拉，不让每个打开正文页的人先付这笔。 */
  const [closedCards, setClosedCards] = useState<string[]>(() => {
    const v = safeGet('nf:aside-cards')
    if (v == null) return ['disc', 'check', 'mat']
    try {
      const a = JSON.parse(v)
      return Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string') : ['disc', 'check', 'mat']
    } catch {
      return ['disc', 'check', 'mat']
    }
  })
  const toggleCard = (id: string) => {
    const next = closedCards.includes(id) ? closedCards.filter((x) => x !== id) : [...closedCards, id]
    setClosedCards(next)
    safeSet('nf:aside-cards', JSON.stringify(next))
  }

  /**
   * 随查的内容本体（9-4 重排）：细纲 → 写到的人 → 本章伏笔 → 用到的词 / 数值 → 约束 → 纪律。
   *
   * 旧顺序把「写作纪律」摆在第二卡，一进正文页先看到一堆规则，真要用的人名和伏笔反而要往下滚。
   * 顺序按「写这一章时抬眼看几次」排：这章要干什么 → 谁在场 → 埋了什么 → 用了什么词 → 不许写什么 → 自查。
   */
  const asideCards = (
    <>
      {/* E-2：上一章最后三段。写新章开头最常问的一句是「上一章收在哪」，
          为这一句切页不值得；只读一章一行，不扫全书。 */}
      {prevPeek && (
        <AsideCard
          id="prev"
          title="上一章结尾"
          link={{ to: `/manuscript?index=${prevPeek.index}`, text: '去上一章' }}
          collapsed={closedCards.includes('prev')}
          onToggle={() => toggleCard('prev')}
        >
          <p className="mb-1 text-micro text-ink-soft/60">
            第 {prevPeek.index} 章{prevPeek.title ? ` · ${prevPeek.title}` : ''} 最后 {prevPeek.tail.length} 段
          </p>
          <div className="space-y-1 text-small leading-[1.7] text-ink/80">
            {prevPeek.tail.map((p, i) => (
              <p key={i} className="line-clamp-3">{p}</p>
            ))}
          </div>
        </AsideCard>
      )}

      {/* 素材：写到卡住那一刻，最需要的是一句能马上用上的景物/台词。
          卡片收起就不挂载，展开才拉索引；插入走 onChange，撤销与落盘都跟着正常走。 */}
      <AsideCard
        id="mat"
        title="素材"
        collapsed={closedCards.includes('mat')}
        onToggle={() => toggleCard('mat')}
      >
        <MaterialAside projectId={chapter.projectId} chapterIndex={chapter.index} onInsert={insertBlock} />
      </AsideCard>

      {/* 写到第三章就忘了这一章要干什么：细纲就摆在正文旁边，不用切页 */}
      {(chapter.goal || chapter.conflict || chapter.hookType || chapter.pleasureType) && (
        <AsideCard
          id="goal"
          title="本章细纲"
          link={{ to: '/chapters', text: '细纲' }}
          collapsed={closedCards.includes('goal')}
          onToggle={() => toggleCard('goal')}
        >
          <ul className="space-y-1.5 text-small leading-[1.65]">
            {chapter.goal && (
              <li>
                <span className="text-ink-soft/85">目标 </span>
                <span className="text-ink/85">{chapter.goal}</span>
              </li>
            )}
            {chapter.conflict && (
              <li>
                <span className="text-ink-soft/85">冲突 </span>
                <span className="text-ink/85">{chapter.conflict}</span>
              </li>
            )}
            {(chapter.hookType || chapter.pleasureType) && (
              <li className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-small text-ink-soft/85">
                {chapter.hookType && <span>钩子 · {chapter.hookType}</span>}
                {chapter.pleasureType && <span>爽点 · {chapter.pleasureType}</span>}
              </li>
            )}
          </ul>
        </AsideCard>
      )}

      <AsideCard
        id="people"
        title="写到的人"
        count={hitPeople.length}
        link={{ to: '/characters', text: '谱系' }}
        collapsed={closedCards.includes('people')}
        onToggle={() => toggleCard('people')}
      >
        {hitPeople.length === 0 ? (
          <p className="text-small leading-[1.65] text-ink-soft/85">还没出现已登记的人名。</p>
        ) : (
          <ul className="space-y-2">
            {hitPeople.slice(0, 6).map((p) => {
              const said = voiceOf(p.name)
              return (
                <li key={p.id} className="text-small leading-[1.65]">
                  <span className="font-medium text-ink">{p.name}</span>
                  {p.role && <span className="ml-1 text-ink-soft/85">{p.role}</span>}
                  {(p.want || p.obstacle) && (
                    <div className="text-small text-ink-soft/85">
                      {p.want}
                      {p.want && p.obstacle ? ' · ' : ''}
                      {p.obstacle}
                    </div>
                  )}
                  {characterBrief(p).length > 0 && (
                    <div className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 text-small text-ink-soft/85">
                      {characterBrief(p).map((f) => (
                        <span key={f.label}><span className="text-ink-soft/60">{f.label} </span>{f.value}</span>
                      ))}
                    </div>
                  )}
                  {/* 上一次出场（V3）：写到第 300 章时，这个人的上一次登场往往就是「他现在的状态」 */}
                  {lastSeen?.get(p.id!) ? (
                    <div data-testid="last-seen" className="mt-0.5 text-micro text-ink-soft/85">
                      <span className="text-ink-soft/60">上次出场 </span>
                      第 {lastSeen.get(p.id!)} 章
                    </div>
                  ) : null}
                  {/* 语气样本（E-3）：这个人最近说过的两句，写对白时不用切页去翻 */}
                  {said.length > 0 && (
                    <div data-testid="voice-sample" className="mt-0.5 text-micro leading-[1.6] text-ink-soft/85">
                      <span className="text-ink-soft/60">最近说 </span>
                      {said.map((q, i) => (
                        <span key={i}>{i > 0 ? ' · ' : ''}「{q}」</span>
                      ))}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </AsideCard>

      <AsideCard
        id="fores"
        title="本章伏笔"
        count={openFores.length || undefined}
        link={{ to: '/foreshadows', text: '全部' }}
        collapsed={closedCards.includes('fores')}
        onToggle={() => toggleCard('fores')}
      >
        {openFores.length === 0 ? (
          <p className="text-small leading-[1.65] text-ink-soft/85">
            {chapterFores.length ? '这一章的伏笔都收完了。' : '这一章没安排埋或收。'}
          </p>
        ) : (
          <ul className="space-y-2">
            {openFores.slice(0, 5).map((f) => {
              const plant = f.plantChapter === chapter.index
              return (
                <li key={f.id} className="flex items-start gap-1.5">
                  <span
                    className={`mt-[2px] shrink-0 rounded px-1 text-small leading-4 ${
                      plant ? 'bg-brand/12 text-brand' : 'bg-warn-bg-strong text-warn-ink-soft'
                    }`}
                  >
                    {plant ? '埋' : '收'}
                  </span>
                  <span className="min-w-0 flex-1 text-small leading-[1.65] text-ink/85">
                    {f.content || '未命名伏笔'}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </AsideCard>

      <AsideCard
        id="terms"
        title="用到的词"
        count={hitTerms.length}
        link={{ to: '/setting?tab=名词表', text: '名词表' }}
        collapsed={closedCards.includes('terms')}
        onToggle={() => toggleCard('terms')}
      >
        {hitTerms.length === 0 ? (
          <p className="text-small leading-[1.65] text-ink-soft/85">正文里还没有登记过的名词。</p>
        ) : (
          <ul className="space-y-2">
            {hitTerms.slice(0, 6).map((t) => (
              <li key={t.id} className="text-small leading-[1.65]">
                <span className="font-medium text-ink">{t.name}</span>
                {t.id != null && (
                  <Link
                    to={`/setting?tab=${encodeURIComponent('名词表')}&q=${encodeURIComponent(t.name)}&id=${t.id}`}
                    className="ml-1 text-brand hover:underline"
                    title="去设定看这一条的完整定义"
                  >
                    设定 →
                  </Link>
                )}
                {t.definition && (
                  <div className="line-clamp-2 text-small text-ink-soft/85">{t.definition}</div>
                )}
              </li>
            ))}
          </ul>
        )}
      </AsideCard>

      {(facts ?? []).length > 0 && (
        <AsideCard
          id="facts"
          title="写到的数值"
          count={hitFacts.length}
          link={{ to: '/setting?tab=数值表', text: '登记表' }}
          collapsed={closedCards.includes('facts')}
          onToggle={() => toggleCard('facts')}
        >
          {hitFacts.length === 0 ? (
            <p className="text-small leading-[1.65] text-ink-soft/85">正文里还没出现登记过的数值名词。</p>
          ) : (
            <ul className="space-y-1.5">
              {hitFacts.slice(0, 6).map((f) => (
                <li key={f.id} className="flex items-baseline gap-1.5 text-small leading-[1.65]">
                  <span className="min-w-0 flex-1 truncate text-ink/85">{f.name}</span>
                  <span className="shrink-0 tabular-nums font-medium text-ink">
                    {hasNumericValue(f.value) ? f.value : '未填'}
                    {f.unit && <span className="ml-0.5 text-small text-ink-soft/85">{f.unit}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </AsideCard>
      )}

      {liveRules.length > 0 && (
        <AsideCard
          id="rules"
          title="能力约束"
          count={liveRules.length}
          link={{ to: '/setting?tab=约束词典', text: '设置' }}
          collapsed={closedCards.includes('rules')}
          onToggle={() => toggleCard('rules')}
        >
          <ul className="space-y-1.5">
            {liveRules.slice(0, 4).map((r) => (
              <li key={r.id} className="text-small leading-[1.6] text-ink-soft/85">
                <span className="text-ink/85">{r.label || '未命名规则'}</span>
                <span className="text-ink-soft/85">
                  {r.abilityKeyword ? `：写「${r.abilityKeyword}」时不能同时出现「${r.forbidKeyword || '…'}」` : ''}
                </span>
              </li>
            ))}
          </ul>
        </AsideCard>
      )}

      {/* 写作纪律：从前是常驻一栏规则，现在折成「点开才看的结果区」 */}
      {dir && (dir.discipline ?? []).some((x) => x.trim()) && (
        <AsideCard
          id="disc"
          title="写作纪律"
          link={{ to: '/direction', text: '方向' }}
          collapsed={closedCards.includes('disc')}
          onToggle={() => toggleCard('disc')}
        >
          {ruleResults ? (
            <ul className="space-y-1.5 text-small leading-[1.65]">
              {ruleResults.map((r) => (
                <li key={r.rule} className="flex items-start gap-1.5">
                  <span
                    className={`mt-[1px] shrink-0 ${
                      r.status === 'hit' ? 'text-warn-ink-soft' : r.status === 'ok' ? 'text-success-ink' : 'text-ink-soft/85'
                    }`}
                    aria-hidden
                  >
                    {r.status === 'hit' ? '!' : r.status === 'ok' ? '✓' : '·'}
                  </span>
                  <span className="min-w-0">
                    <span className="text-ink/85">{r.rule}</span>
                    <span className="ml-1 text-ink-soft/85">{r.text}</span>
                    {r.evidence && <span className="block text-micro text-ink-soft/85">{r.evidence}</span>}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <ul className="space-y-1.5 text-small leading-[1.65]">
              {(dir.discipline ?? [])
                .filter((x) => x.trim())
                .map((rule) => (
                  <li key={rule} className="flex gap-1.5">
                    <span className="shrink-0 text-ink-soft/85">·</span>
                    <span className="min-w-0 text-ink/85">{rule}</span>
                  </li>
                ))}
            </ul>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
            <Btn className="px-2 py-0.5 text-small" onClick={runDiscipline}>
              {ruleResults ? '再查一次' : '检查本章'}
            </Btn>
            <span className="text-micro text-ink-soft/85">只查说明文长度、连续被动、章末套话；其余自己对照</span>
          </div>
        </AsideCard>
      )}

      {/* E-4：章末自检 5 项。机器只报它真能算的（段长、句式、引号占比、结尾字符），
          点一条就跳回正文里那一处，不让人自己找。 */}
      <AsideCard
        id="check"
        title="章末自检"
        count={warnChecks || undefined}
        collapsed={closedCards.includes('check')}
        onToggle={() => toggleCard('check')}
      >
        <ul className="space-y-1.5 text-small leading-[1.6]">
          {selfChecks.map((it) => (
            <li key={it.key} className="flex items-start gap-1.5">
              <span
                aria-hidden
                className={`mt-[1px] shrink-0 ${
                  it.status === 'warn' ? 'text-warn-ink-soft' : it.status === 'ok' ? 'text-success-ink' : 'text-ink-soft/85'
                }`}
              >
                {it.status === 'warn' ? '!' : it.status === 'ok' ? '✓' : '·'}
              </span>
              <button
                type="button"
                onClick={() => it.at != null && gotoOffset(it.at)}
                disabled={it.at == null}
                title={it.at != null ? '跳到正文里这一处' : '这一项没有具体位置'}
                className="min-w-0 flex-1 text-left disabled:cursor-default"
              >
                <span className="text-ink/85">{it.label}</span>
                <span className="ml-1 text-ink-soft/85">{it.text}</span>
                {it.evidence && <span className="block text-micro text-ink-soft/60">{it.evidence}</span>}
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-micro text-ink-soft/60">
          只算机器算得准的五项；钩子兑现得好不好，工具不猜。
        </p>
      </AsideCard>
    </>
  )

  /**
   * 第13项：随查是可停靠的右侧栏，不再有浮层形态。
   * 窗口宽度 >=1280 时按偏好常驻；960–1279px 下由工具条按钮打开后同样停靠在右侧，
   * 正文区缩窄但仍可编辑——边看边写。左缘拖拽手柄调宽度，标题栏可关闭。
   */
  const aside = (
    <aside
      aria-label="随查"
      style={{ width: asideFit }}
      className="relative flex shrink-0 flex-col overflow-y-auto border-l border-line bg-paper-deep/25 thin-scroll">
      <div
        role="separator"
        aria-label="拖动调整随查栏宽度"
        aria-orientation="vertical"
        title="拖动调整随查栏宽度"
        onPointerDown={onAsideDragStart}
        onPointerMove={onAsideDragMove}
        onPointerUp={onAsideDragEnd}
        onPointerCancel={onAsideDragEnd}
        className="absolute left-0 top-0 z-10 h-full w-1.5 cursor-col-resize transition-colors hover:bg-brand/40"
      />
      <div className="flex items-center justify-between border-b border-line px-3.5 py-3">
        <span className="text-small font-medium">随查</span>
        <div className="flex items-center gap-2">
          <span className="text-small text-ink-soft/85">跟着正文变</span>
          <button
            onClick={() => {
              setAsideOn(false)
              safeSet('nf:aside', '0')
            }}
            title="收起随查栏，正文占满宽度"
            className="tap rounded-md px-1.5 py-0.5 text-small text-ink-soft hover:bg-paper-deep hover:text-ink"
          >
            收起
          </button>
        </div>
      </div>
      {asideCards}
    </aside>
  )

  return (
    <div ref={workRef} className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
      {conflict && (
        <div className="border-b border-danger-line bg-danger-bg px-5 py-2.5 text-small text-danger-ink-strong">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              这一章在另一个标签页被改过（
              {new Date(conflict.at).toLocaleTimeString('zh-CN', { hour12: false })}），自动保存已暂停。
              <span className="ml-1 text-danger-ink/70">
                对方 {countWords(conflict.theirs).toLocaleString()} 字 · 我的 {words.toLocaleString()} 字
              </span>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {!canEdit ? (
                <span className="text-warn-ink-soft/80">当前身份不能处理冲突，请切到作者</span>
              ) : confirmOverwrite && confirmOverwrite !== 'rescue' ? (
                <>
                  <span className="text-danger-ink/80">被覆盖的一版会存进历史，仍要继续？</span>
                  <Btn size="sm" variant="danger" onClick={() => void doOverwrite(confirmOverwrite)}>
                    确认覆盖
                  </Btn>
                  <Btn size="sm" variant="ghost" onClick={() => setConfirmOverwrite(null)}>
                    取消
                  </Btn>
                </>
              ) : (
                <>
                  <Btn size="sm" variant="danger" onClick={() => setConfirmOverwrite('mine')}>
                    保留我的，覆盖对方
                  </Btn>
                  <Btn size="sm" onClick={() => setConfirmOverwrite('theirs')}>
                    用对方的覆盖我
                  </Btn>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {rescue && rescue.content !== text && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-warn-line bg-warn-bg px-5 py-2 text-small text-warn-ink">
          <span>
            上次离开这一章时有 {countWords(rescue.content).toLocaleString()} 字没存上（另一处也改过），留了一份本地版本。
          </span>
          <span className="flex shrink-0 flex-wrap gap-2">
            {canEdit && confirmOverwrite === 'rescue' ? (
              <>
                <span className="text-warn-ink-soft/80">覆盖前会先给库里那版留底，仍要继续？</span>
                <button
                  onClick={() => void doOverwrite('rescue')}
                  className="rounded-lg border border-warn-line-strong bg-surface px-2 py-1 font-medium text-warn-ink-soft hover:bg-warn-bg-strong"
                >
                  确认用这份
                </button>
                <Btn size="sm" variant="ghost" onClick={() => setConfirmOverwrite(null)}>取消</Btn>
              </>
            ) : (
              <button
                disabled={!canEdit}
                onClick={() => setConfirmOverwrite('rescue')}
                className="rounded-lg border border-warn-line-strong bg-surface px-2 py-1 font-medium text-warn-ink-soft hover:bg-warn-bg-strong disabled:opacity-50"
              >
                用这份
              </button>
            )}
            <Btn
              size="sm"
              variant="ghost"
              className="text-warn-ink-soft/70 hover:text-warn-ink"
              onClick={() => {
                clearRescue(chapter.id!)
                setRescue(null)
              }}
            >
              丢弃
            </Btn>
          </span>
        </div>
      )}

      {/* E-7 同章占用：另一个窗口也在改这一章时先说一声，别变成「谁后存谁赢」 */}
      {othersEditing.length > 0 && (
        <div
          data-testid="presence-bar"
          className="flex items-center justify-between gap-2 border-b border-warn-line bg-warn-bg px-5 py-1.5 text-small text-warn-ink"
        >
          <span className="min-w-0 truncate">
            {othersEditing.join('、')} 也在改这一章（30 秒内还有动作）。两个人同时写，后保存的会把先保存的盖掉。
          </span>
          <button
            onClick={() => void openHist()}
            className="shrink-0 rounded-md px-1.5 py-0.5 text-warn-ink-soft/85 hover:bg-warn-bg-strong hover:text-warn-ink"
          >
            看历史
          </button>
        </div>
      )}
      {saveFailed && !failDismissed && (
        <div
          data-testid="save-failed-banner"
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-danger-line bg-danger-bg px-5 py-2 text-small text-danger-ink-strong"
        >
          <span className="min-w-0">
            这一章没写进本机数据库 —— 字还在窗口里，但关掉窗口就没了。先别关，点右边重试。
          </span>
          <span className="flex shrink-0 items-center gap-2">
            <Btn size="sm" variant="danger" onClick={() => void retrySave()}>重试保存</Btn>
            <Btn size="sm" variant="ghost" className="text-danger-ink/70" onClick={() => setFailDismissed(true)}>
              知道了，先继续写
            </Btn>
          </span>
        </div>
      )}

      {/* 章节标题是可编辑 input，没法直接当 h1；给读屏留一个真正的页面标题 */}
      <h1 className="sr-only">{`第 ${chapter.index} 章 ${chapter.title || '未命名'}`}</h1>
      {!canEdit && (
        <div className="border-b border-warn-line bg-warn-bg px-5 py-1.5 text-small text-warn-ink-strong">
          当前身份「{role}」只能看和批注，正文不可改。{ROLE_HINT[role]}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
        {/* 标题这一组吃剩余宽度：原来 input 只有默认 20 字宽（186px），1440 屏也照样 12 字截断 —— 宽屏白瞎半行 */}
        <div className="flex min-w-0 flex-1 basis-[220px] items-center gap-2">
          <span className="shrink-0 text-small text-ink-soft/85">第 {chapter.index} 章</span>
          <input
            aria-label="章节标题"
            readOnly={!canEdit}
            title={titleDraft || '章节标题'}
            className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1 py-0.5 text-sm font-semibold outline-none hover:border-line focus:border-brand focus:bg-surface read-only:pointer-events-none"
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            placeholder="章节标题"
            onBlur={() => {
              const next = titleDraft.trim()
              if (next !== chapter.title) void commitMeta({ title: next })
              else setTitleDraft(chapter.title)
            }}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
        </div>
        {/* 1280 默认窗口下这一组会溢出到随查栏底下，「专注/随查」点不动，所以允许换行 */}
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
          <Link
            to="/foreshadows"
            title={
              plantHere || collectHere
                ? `本章要埋 ${plantHere} 条、要收 ${collectHere} 条`
                : `全书还有 ${openAll} 条没回收`
            }
            className={`flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-small tabular-nums transition-[color,border-color,background-color] ${
              plantHere || collectHere
                ? 'border-brand/35 bg-brand/5 text-brand'
                : 'border-line/70 text-ink-soft/85 hover:border-brand/35 hover:text-brand'
            }`}
          >
            <span aria-hidden>✦</span>
            {plantHere || collectHere ? `埋 ${plantHere} · 收 ${collectHere}` : `未回收 ${openAll}`}
          </Link>
          <Select
            compact
            aria-label="本章状态"
            title={canEdit ? '切换章节状态' : `当前身份「${role}」不能改状态`}
            disabled={!canEdit}
            // 老数据的 todo 是 draft 的同义别名，下拉里没有独立项：映射过去，避免显示空白
            value={normalizeStatus(chapter.status) === 'todo' ? 'draft' : normalizeStatus(chapter.status)}
            onChange={(e) => void commitMeta({ status: e.target.value as ChapterRow['status'] })}
            className="h-7 rounded-md border border-line bg-surface px-1.5 text-small text-ink disabled:opacity-50"
          >
            {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
          {/* 组 1 · 章节状态 / 保存：状态文本与「立即保存」合成一个出口，只留一个语义入口 */}
          <button
            onClick={() => void saveNow()}
            disabled={!canEdit}
            title={saving ? '正在写入本机数据库' : '本章落盘状态；点这里立即保存（Ctrl S）'}
            className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border px-2 text-small tabular-nums transition-colors disabled:opacity-50 ${
              chapterSaveLabel.tone === 'warn'
                ? 'border-danger-line bg-danger-bg text-danger-ink'
                : 'border-line/70 text-ink-soft/85 hover:border-brand/35 hover:text-brand'
            }`}
          >
            <span
              aria-hidden
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                saving ? 'animate-pulse bg-brand' : chapterSaveLabel.tone === 'warn' ? 'bg-danger-dot' : 'bg-brand/70'
              }`}
            />
            {saving ? '保存中…' : chapterSaveLabel.text ? `本章${chapterSaveLabel.text}` : '未改动 · 点此保存'}
          </button>

          {/* 组分隔线只在 1280 以上出现：960 工具条会折成两行，
              分隔线单挂在行尾像一根多余的竖线（实测 960 行尾「章」后面就吊着一根） */}
          <span aria-hidden data-testid="nf-tb-sep" className="mx-0.5 hidden h-4 w-px shrink-0 bg-line min-[1280px]:block" />

          {/* 组 2 · 导出 / 复制：宽屏一个「导出」入口收四档（原来只有 Markdown 一档，
              想投带缩进的稿子得把窗口缩到 1279 以下才找得到；现在宽窄两套都能摸到 Word） */}
          <div className="hidden items-center gap-1 min-[1280px]:flex">
            <Btn size="toolbar" variant="ghost" title="复制本章正文（不带标题，直接贴投稿框）" onClick={() => void copyChapter()}>复制本章</Btn>
            <Popover
              align="right"
              label="导出本章"
              panelClassName="w-56 p-1"
              trigger={({ open, toggle }) => (
                <button
                  onClick={toggle}
                  aria-expanded={open}
                  title="导出本章：Markdown 三档 + Word"
                  className="inline-flex h-7 shrink-0 items-center rounded-md border border-line/70 px-2 text-small text-ink-soft/85 transition-colors hover:border-brand/35 hover:text-brand"
                >
                  导出
                </button>
              )}
            >
              {(close) => (
                <div className="flex flex-col">
                  <button className="menu-item" onClick={() => { close(); void exportChapter() }}>导出 Markdown</button>
                  <button className="menu-item" onClick={() => { close(); void exportChapter('keep') }} title="手打的全角空格原样保留">
                    导出（保留段首缩进）
                  </button>
                  <button className="menu-item" onClick={() => { close(); void exportChapter('pad2') }} title="每段统一补两个全角空格">
                    导出（段首补两字符）
                  </button>
                  <button
                    className="menu-item"
                    onClick={() => { close(); void exportWord() }}
                    title="宋体小四、1.5 倍行距、段首缩进两字，直接能交"
                  >
                    导出 Word（.docx）
                  </button>
                  <button
                    className="menu-item"
                    onClick={() => { close(); void exportBook() }}
                    title="整本一个 .docx：章间分页、空章跳过，排版口径与「导出 Word」一致"
                    data-testid="export-book-docx"
                  >
                    导出全书 Word（.docx）
                  </button>
                </div>
              )}
            </Popover>
            <Btn size="toolbar" variant="ghost" title="在光标处插入场景分隔（Ctrl+Shift+Enter）" disabled={!canEdit} onClick={insertBreak}>场景分隔</Btn>
          </div>
          <div className="min-[1280px]:hidden">
            <Popover
              align="right"
              label="更多章节操作"
              panelClassName="w-52 p-1"
              trigger={({ open, toggle }) => (
                <button
                  onClick={toggle}
                  aria-expanded={open}
                  title="复制、导出、场景分隔"
                  className="inline-flex h-7 shrink-0 items-center rounded-md border border-line/70 px-2 text-small text-ink-soft/85 transition-colors hover:border-brand/35 hover:text-brand"
                >
                  更多
                </button>
              )}
            >
              {(close) => (
                <div className="flex flex-col">
                  <button className="menu-item" onClick={() => { close(); void copyChapter() }}>复制本章</button>
                  <button className="menu-item" onClick={() => { close(); void exportChapter() }}>导出本章</button>
                  <button className="menu-item" onClick={() => { close(); void exportChapter('keep') }} title="手打的全角空格原样保留">
                    导出（保留段首缩进）
                  </button>
                  <button className="menu-item" onClick={() => { close(); void exportChapter('pad2') }} title="每段统一补两个全角空格">
                    导出（段首补两字符）
                  </button>
                  <button
                    className="menu-item"
                    onClick={() => { close(); void exportWord() }}
                    title="宋体小四、1.5 倍行距、段首缩进两字，直接能交"
                  >
                    导出 Word（.docx）
                  </button>
                  <button
                    className="menu-item"
                    onClick={() => { close(); void exportBook() }}
                    title="整本一个 .docx：章间分页、空章跳过，排版口径与「导出 Word」一致"
                    data-testid="export-book-docx"
                  >
                    导出全书 Word（.docx）
                  </button>
                  <button className="menu-item" onClick={() => { close(); insertBreak() }} disabled={!canEdit}>场景分隔</button>
                </div>
              )}
            </Popover>
          </div>

          {/* 章级操作：拆章 / 合章 / 上移下移。三个都走 reorderChapters，
              章号一动，伏笔、追读、卷区间、人物首现、年表会一起搬 —— 不会只剩目录变了。 */}
          <Popover
            align="right"
            label="章节操作"
            panelClassName="w-64 p-1"
            trigger={({ open, toggle }) => (
              <button
                onClick={toggle}
                aria-expanded={open}
                title="章节操作：从光标处拆章、与下一章合并、上移、下移"
                data-testid="nf-chapter-ops"
                className="inline-flex h-7 shrink-0 items-center rounded-md border border-line/70 px-2 text-small text-ink-soft/85 transition-colors hover:border-brand/35 hover:text-brand"
              >
                章
              </button>
            )}
          >
            {(close) => (
              <div className="flex flex-col">
                <button
                  className="menu-item"
                  data-testid="nf-split"
                  disabled={!canEdit}
                  title="把光标后面的内容切成下一章；拆之前自动留一版全文快照"
                  onClick={async () => {
                    close()
                    if (!canEdit) return toast('当前身份不能改章节结构', 'error')
                    const at = bodyEl()?.selectionStart ?? 0
                    const res: ChapterOpResult = await splitChapter({ ...chapter, content: text }, at)
                    toast(res.message, res.ok ? 'ok' : 'error')
                    /* 拆完跟过去：作家拆章就是为了接着写后半段，停在原地等于让他自己翻目录 */
                    if (res.ok && res.index != null) window.location.hash = '#/manuscript?index=' + res.index
                  }}
                >
                  从光标处拆章
                </button>
                <button
                  className="menu-item"
                  data-testid="nf-merge"
                  data-armed={mergeArm ? 'yes' : 'no'}
                  disabled={!canEdit}
                  title="与下一章合并：两章各留一版快照，原章进回收站 7 天"
                  onClick={async () => {
                    if (!canEdit) { close(); return toast('当前身份不能改章节结构', 'error') }
                    if (!mergeArm) { setMergeArm(true); return }
                    close()
                    setMergeArm(false)
                    const res = await mergeWithNext({ ...chapter, content: text })
                    toast(res.message, res.ok ? 'ok' : 'error')
                    if (res.ok && res.index != null) window.location.hash = '#/manuscript?index=' + res.index
                  }}
                >
                  {mergeArm ? '确认合并（并入第 ' + chapter.index + ' 章的下一章）' : '与下一章合并'}
                </button>
                <button
                  className="menu-item"
                  data-testid="nf-move-up"
                  disabled={!canEdit || !hasPrev}
                  title={hasPrev ? '本章上移一位（章号会顺延，伏笔/追读一起搬）' : '已经是第一章，没法再上移'}
                  onClick={async () => {
                    close()
                    if (!canEdit) return toast('当前身份不能改章节结构', 'error')
                    const res = await moveChapter(chapter, -1)
                    toast(res.message, res.ok ? 'ok' : 'error')
                    if (res.ok && res.index != null) window.location.hash = '#/manuscript?index=' + res.index
                  }}
                >
                  本章上移一位
                </button>
                <button
                  className="menu-item"
                  data-testid="nf-move-down"
                  disabled={!canEdit || !hasNext}
                  title={hasNext ? '本章下移一位' : '已经是最后一章，没法再下移'}
                  onClick={async () => {
                    close()
                    if (!canEdit) return toast('当前身份不能改章节结构', 'error')
                    const res = await moveChapter(chapter, 1)
                    toast(res.message, res.ok ? 'ok' : 'error')
                    if (res.ok && res.index != null) window.location.hash = '#/manuscript?index=' + res.index
                  }}
                >
                  本章下移一位
                </button>
                <p className="px-2 py-1 text-micro leading-[1.5] text-ink-soft/70">
                  拆/合都会在历史里留底；合掉的那章在回收站放 7 天。
                </p>
              </div>
            )}
          </Popover>

          <span aria-hidden data-testid="nf-tb-sep" className="mx-0.5 hidden h-4 w-px shrink-0 bg-line min-[1280px]:block" />

          {/* 组 3 · 排版 / 专注 / 随查 */}
          <button
            onClick={() => {
              /* 两个上方面板不许一起开着占纸面（R2-5）：开这个就收那个 */
              const next = !typeOpen
              if (next && ttsOpen) {
                ttsStop()
                setTtsOpen(false)
              }
              setTypeOpen(next)
            }}
            title="排版：字号、行距、栏宽"
            aria-expanded={typeOpen}
            className={`inline-flex h-7 shrink-0 items-center rounded-md border px-1.5 text-small transition-colors ${
              typeOpen
                ? 'border-brand/40 bg-brand/5 text-brand'
                : 'border-line/70 text-ink-soft/85 hover:border-brand/35 hover:text-brand'
            }`}
          >
            Aa
          </button>
          <button
            onClick={() => {
              if (ttsOpen) ttsStop()
              const next = !ttsOpen
              /* 同理：开朗读就收排版面板，别让两块面板一起把纸面挤到 240px 底线 */
              if (next) setTypeOpen(false)
              setTtsOpen(next)
            }}
            title="朗读校对：让机器念一遍，耳朵比眼睛更容易抓到别扭的句子"
            aria-pressed={ttsOpen}
            data-testid="tts-toggle"
            className={`inline-flex h-7 shrink-0 items-center rounded-md border px-1.5 text-small transition-colors ${
              ttsOpen
                ? 'border-brand/40 bg-brand/5 text-brand'
                : 'border-line/70 text-ink-soft/85 hover:border-brand/35 hover:text-brand'
            }`}
          >
            朗读
          </button>
          <button
            onClick={() => onZen?.(!zen)}
            title={zen ? '退出专注（Esc）' : '专注：只留正文'}
            aria-pressed={!!zen}
            className={`inline-flex h-7 shrink-0 items-center rounded-md border px-1.5 text-small transition-colors ${
              zen
                ? 'border-brand/40 bg-brand/5 text-brand'
                : 'border-line/70 text-ink-soft/85 hover:border-brand/35 hover:text-brand'
            }`}
          >
            {zen ? '退出专注' : '专注'}
          </button>
          {!zen && (
            <button
              onClick={() => {
                /* 开了也看不见的时候别改偏好：亮着灯却没栏，比不给开更让人怀疑软件坏了 */
                if (!asideOn && wouldNarrow) {
                  flashAsideHint()
                  return
                }
                setAsideOn(!asideOn)
                safeSet('nf:aside', asideOn ? '0' : '1')
              }}
              title={
                asideNarrow
                  ? `窗口太窄：开随查要给正文留 540px，这里只有 ${Math.max(0, workW)}px；拉宽窗口或收起章节列表就能开`
                  : asideOn
                    ? '收起右侧随查栏'
                    : '打开随查栏（细纲 / 伏笔 / 人物 / 名词 / 数值）；可拖左缘调宽'
              }
              aria-pressed={!!asideOn}
              data-forced={asideNarrow ? 'narrow' : undefined}
              className={`relative inline-flex h-7 shrink-0 items-center rounded-md border px-1.5 text-small transition-colors ${
                asideOn
                  ? 'border-brand/40 bg-brand/5 text-brand'
                  : 'border-line/70 text-ink-soft/85 hover:border-brand/35 hover:text-brand'
              }`}
            >
              随查
              {asideNarrow && (
                <span
                  aria-hidden
                  className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-amber-500 ring-1 ring-surface"
                />
              )}
            </button>
          )}
        </div>
      </div>

      {asideHint && (
        <div
          data-testid="aside-hint"
          role="status"
          aria-live="polite"
          className="flex items-start gap-2 border-b border-warn-line bg-warn-bg px-5 py-1.5 text-small text-warn-ink-strong"
        >
          <span aria-hidden className="mt-[3px] h-1.5 w-1.5 shrink-0 rounded-full bg-warn-dot" />
          <span className="min-w-0">{asideHint}</span>
        </div>
      )}

      {findOpen && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface py-1.5 px-5">
          <input
            id="nf-find"
            value={findTerm}
            placeholder="在正文里找…"
            onChange={(e) => {
              setFindTerm(e.target.value)
              // 不抢焦点：抢了之后查找框只能输入一个字（P1）
              findStep(e.target.value, 0, false)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                if (e.ctrlKey || e.metaKey) replaceOne()
                else findStep(findTerm, e.shiftKey ? -1 : 1)
              } else if (e.key === 'Escape') {
                e.preventDefault()
                setFindOpen(false)
              }
            }}
            className="min-w-0 flex-1 rounded-md border border-line bg-paper/60 px-2 py-1 text-h3 text-ink outline-none focus:border-brand"
          />
          <input
            id="nf-repl"
            value={replTerm}
            placeholder="替换为…（留空＝删除）"
            disabled={!canEdit}
            title={canEdit ? '替换成什么；留空就是把这几个字删掉' : `当前身份「${role}」不能改正文`}
            onChange={(e) => setReplTerm(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                replaceOne()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                setFindOpen(false)
              }
            }}
            className="min-w-0 flex-1 rounded-md border border-line bg-paper/60 px-2 py-1 text-h3 text-ink outline-none focus:border-brand disabled:opacity-50"
          />
          <Select
            compact
            aria-label="替换范围"
            value={replScope}
            onChange={(e) => {
              setReplScope(e.target.value as 'chapter' | 'volume' | 'book')
              setBatch(null)
            }}
            title={canEdit ? '替换范围：本章最快；本卷 / 全书会先扫一遍，把要改多少章多少处报给你' : `当前身份「${role}」不能改正文`}
            disabled={!canEdit}
            className="h-[30px] shrink-0 rounded-md border border-line bg-paper/60 px-1 text-small text-ink disabled:opacity-50"
          >
            <option value="chapter">本章</option>
            <option value="volume">本卷</option>
            <option value="book">全书</option>
          </Select>
          <span className="shrink-0 text-small tabular-nums text-ink-soft/85">
            {findTerm ? (findHit?.total ? `${findHit.nth}/${findHit.total}` : '没有') : ''}
          </span>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              onClick={() => findStep(findTerm, -1)}
              title="上一处（Shift+Enter）"
              className="tap rounded-md px-1.5 py-1 text-small text-ink-soft hover:bg-paper-deep hover:text-ink"
            >
              ‹
            </button>
            <button
              onClick={() => findStep(findTerm, 1)}
              title="下一处（Enter）"
              className="tap rounded-md px-1.5 py-1 text-small text-ink-soft hover:bg-paper-deep hover:text-ink"
            >
              ›
            </button>
            <button
              data-testid="nf-replace-one"
              onClick={replaceOne}
              disabled={!canEdit || !findTerm || replScope !== 'chapter'}
              title={replScope === 'chapter' ? '替换这一处，然后跳到下一个（Ctrl+Enter）' : '一次一处只支持本章；本卷 / 全书请用右边的批量替换'}
              className="tap rounded-md border border-line px-2 py-1 text-small text-ink-soft transition-colors hover:border-brand/40 hover:text-ink disabled:opacity-40"
            >
              替换
            </button>
            <button
              data-testid="nf-replace-all"
              onClick={() => (replScope === 'chapter' ? replaceAllHere() : void scanBatch())}
              disabled={!canEdit || !findTerm}
              title={
                replScope === 'chapter'
                  ? '本章全部替换（一次撤销可整批退回）'
                  : `先扫一遍${replScope === 'book' ? '全书' : '本卷'}，报出要改多少章多少处，再动手`
              }
              className="tap rounded-md border border-line px-2 py-1 text-small text-ink-soft transition-colors hover:border-brand/40 hover:text-ink disabled:opacity-40"
            >
              {replScope === 'chapter' ? '全部' : replScope === 'book' ? '替换全书' : '替换本卷'}
            </button>
            <button
              onClick={() => {
                setFindOpen(false)
                setFindTerm('')
                setFindHit(null)
                setFindRange(null)
                setBatch(null)
              }}
              title="关闭（Esc）"
              className="tap rounded-md px-1.5 py-1 text-small text-ink-soft hover:bg-paper-deep hover:text-ink"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {batch && (
        <div
          data-testid="nf-batch"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-brand/25 bg-brand/5 px-5 py-1.5 text-small text-ink"
        >
          <span className="min-w-0">
            {batch.phase === 'scan' && `正在扫${batch.label}… ${batch.done}/${batch.total} 章 · 已找到 ${batch.hits} 处`}
            {batch.phase === 'confirm' && `${batch.label} ${batch.total} 章里共 ${batch.hits} 处、涉及 ${batch.chapters} 章。开始前每章都会先留一份「批量替换前」存档。`}
            {batch.phase === 'run' && `正在替换… ${batch.done}/${batch.total} 章 · 已改 ${batch.hits} 处`}
            {batch.phase === 'done' &&
              (batch.canceled
                ? `已停下：改了 ${batch.chapters} 章 ${batch.hits} 处`
                : `${batch.label}已替换 ${batch.hits} 处，涉及 ${batch.chapters} 章${batch.failed ? `，${batch.failed} 章写入失败` : ''}`)}
          </span>
          <span className="flex shrink-0 items-center gap-2">
            {batch.phase === 'confirm' && (
              <>
                <button
                  data-testid="nf-batch-go"
                  data-armed={needsArm(batch.chapters, batchArm) ? 'no' : 'yes'}
                  onClick={() => {
                    /* 小范围（本章、单卷、不到 50 章）照旧一点就走；
                       大范围先 arm，按钮自己变成「确认改 N 章 M 处」，再点才动手。
                       arm 之后只要范围变了（重新扫）就会退回未 arm。 */
                    if (needsArm(batch.chapters, batchArm)) {
                      setBatchArm(true)
                      return
                    }
                    void runBatch()
                  }}
                  className={
                    needsArm(batch.chapters, true)
                      ? 'rounded-md border border-danger-line-strong bg-danger-bg px-2.5 py-1 text-small font-medium text-danger-ink-strong hover:bg-danger-bg-strong'
                      : 'rounded-md bg-brand px-2.5 py-1 text-small font-medium text-white transition-opacity hover:opacity-90'
                  }
                >
                  {needsArm(batch.chapters, true) ? armLabel(batch.chapters, batch.hits) : '开始替换'}
                </button>
                <button
                  onClick={() => { setBatchArm(false); setBatch(null) }}
                  className="rounded-md border border-line px-2 py-1 text-small text-ink-soft hover:text-ink"
                >
                  取消
                </button>
              </>
            )}
            {(batch.phase === 'scan' || batch.phase === 'run') && (
              <button
                onClick={() => {
                  batchCancel.current = true
                  toast('正在停下：已经改过的章都留了底，可以整批退回')
                }}
                className="rounded-md border border-line px-2 py-1 text-small text-ink-soft hover:text-ink"
              >
                停下
              </button>
            )}
            {batch.phase === 'done' && (
              <>
                {!!batch.taken?.length && !batch.canceled && (
                  <button
                    data-testid="nf-batch-undo"
                    onClick={() => void undoBatch()}
                    title="按每章那条「批量替换前」快照还原"
                    className="rounded-md border border-danger-line-strong bg-danger-bg px-2 py-1 text-small text-danger-ink-strong hover:bg-danger-bg-strong"
                  >
                    撤销这次替换
                  </button>
                )}
                <button
                  onClick={() => setBatch(null)}
                  className="rounded-md border border-line px-2 py-1 text-small text-ink-soft hover:text-ink"
                >
                  知道了
                </button>
              </>
            )}
          </span>
        </div>
      )}

      {typeOpen && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-line bg-paper/60 px-5 py-2 text-small text-ink-soft">
          <TypeGroup label="字号" value={fs} opts={[14, 15, 16, 17, 18]} unit="px" onPick={(v) => pickType('fs', v)} />
          <TypeGroup label="行距" value={lh} opts={[1.7, 1.95, 2.2]} onPick={(v) => pickType('lh', v)} />
          <TypeGroup label="栏宽" value={cw} opts={[34, 40, 46]} unit="字" onPick={(v) => pickType('cw', v)} />
          <SegGroup
            label="字体"
            value={typeface}
            opts={[
              ['auto', '默认'],
              ['serif', '宋'],
              ['sans', '黑'],
              ['kai', '楷'],
            ]}
            onPick={pickTypeface}
          />
          <SegGroup
            label="纸色"
            value={sheet}
            opts={[
              ['plain', '白'],
              ['cream', '米黄'],
              ['olive', '墨绿'],
            ]}
            onPick={pickSheet}
          />
          <SegGroup
            label="段距"
            value={paragap}
            opts={[
              ['blank', '空一行'],
              ['flat', '只换行'],
              ['indent', '缩两字'],
            ]}
            onPick={pickGap}
          />
          {/* 段距是导出口径，编辑器里看不到变化 —— 那就把导出后长什么样直接摆出来，
              别让作者点完发现正文没动、以为坏了 */}
          <span
            className="flex items-center gap-1.5 text-small text-ink-soft/85"
            title="段距只管导出与复制：纯文本里没有半行，编辑器里每行都是满行"
          >
            <span className="shrink-0 opacity-70">导出后</span>
            <span
              data-testid="nf-gap-preview"
              className="max-w-[188px] whitespace-pre-wrap rounded border border-line/60 bg-surface/60 px-1.5 py-0.5 text-micro leading-[1.45] text-ink/85"
            >
              {normalizeBody(GAP_SAMPLE, 'strip', paragap)}
            </span>
          </span>
          <div className="flex items-center gap-1.5">
            <span>标记</span>
            <div className="flex overflow-hidden rounded-md border border-line/70">
              {(
                [
                  ['off', '关'],
                  ['review', '仅审阅'],
                  ['on', '常开'],
                ] as const
              ).map(([v, label]) => (
                <button
                  key={v}
                  onClick={() => pickMark(v)}
                  aria-pressed={markPref === v}
                  title={
                    v === 'off'
                      ? '正文不画任何底纹'
                      : v === 'review'
                        ? '编辑 / 审稿身份打开时画底纹，作者自己写时不画'
                        : '不管什么身份都画底纹'
                  }
                  className={`px-1.5 py-0.5 transition-colors ${
                    markPref === v ? 'bg-brand/10 text-brand' : 'text-ink-soft/85 hover:bg-surface hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <button
            onClick={() => {
              const next = !typewriter
              setTypewriter(next)
              safeSet('nf:typewriter', next ? '1' : '0')
              /* 开的时候立刻响一声：静音/没声都要当场知道，别等敲了半页才发现 */
              if (next) previewType(typeVol || 0.5, typeVoice)
            }}
            aria-pressed={typewriter}
            title="打字机模式：输入时把光标固定在视口三分之一处，不用手动往下拖"
            className={`rounded-md border px-2 py-0.5 transition-colors ${
              typewriter ? 'border-brand/40 bg-brand/10 text-brand' : 'border-line/70 text-ink-soft hover:text-ink'
            }`}
          >
            打字机 {typewriter ? '开' : '关'}
          </button>
          <SegGroup
            label="音效"
            value={typeVol === 0 ? '0' : typeVol < 0.75 ? '0.5' : '1'}
            opts={[
              ['0', '静音'],
              ['0.5', '轻'],
              ['1', '响'],
            ]}
            onPick={(v) => {
              const next = Number(v)
              setTypeVol(next)
              safeSet('nf:type-sound', String(next))
              /* 点了就响一声。原来切档没有反馈，用户没法判断到底有没有生效 */
              if (next > 0) previewType(next, typeVoice)
            }}
          />
          <SegGroup
            label="音色"
            value={typeVoice}
            opts={[
              ['mech', '机械'],
              ['type', '老式'],
              ['soft', '轻点'],
            ]}
            onPick={(v) => {
              const next = normalizeTypeVoice(String(v))
              setTypeVoice(next)
              safeSet('nf:type-voice', next)
              previewType(typeVol || 0.5, next)
            }}
          />
        </div>
      )}

      {/* E-1 朗读校对：按句排队读，读到哪句正文就标哪句 */}
      {ttsOpen && (
        <div
          data-testid="tts-bar"
          data-at={ttsAt}
          className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-paper/60 px-5 py-2 text-small text-ink-soft"
        >
          <span className="text-ink">朗读校对</span>
          <span className="tabular-nums">
            {ttsAt >= 0 ? `第 ${ttsAt + 1} / ${ttsSentences.length} 句` : `共 ${ttsSentences.length} 句`}
          </span>
          <button
            type="button"
            data-testid="tts-play"
            onClick={() => (ttsPlaying ? ttsStop() : ttsRun(sentenceAt(ttsSentences, bodyEl()?.selectionStart ?? 0)))}
            disabled={!ttsSentences.length}
            title="从句首或光标所在句开始读（用的系统语音）"
            className="rounded-md border border-line px-2 py-0.5 text-ink transition-colors hover:border-brand/40 hover:text-brand disabled:opacity-40"
          >
            {ttsPlaying ? '停下' : '读'}
          </button>
          <button
            type="button"
            onClick={() => ttsRun(0)}
            disabled={!ttsSentences.length}
            className="rounded-md border border-line px-2 py-0.5 text-ink transition-colors hover:border-brand/40 hover:text-brand disabled:opacity-40"
          >
            从头读
          </button>
          <button
            type="button"
            onClick={() => ttsRun(Math.max(0, sentenceAt(ttsSentences, bodyEl()?.selectionStart ?? 0)))}
            disabled={!ttsSentences.length}
            title="从光标所在的这一句开始"
            className="rounded-md border border-line px-2 py-0.5 text-ink transition-colors hover:border-brand/40 hover:text-brand disabled:opacity-40"
          >
            从光标处
          </button>
          <TypeGroup
            label="语速"
            value={ttsRate}
            opts={[...TTS_RATES]}
            unit="×"
            onPick={(v) => {
              const r = normalizeRate(String(v))
              setTtsRate(r)
              safeSet('nf:tts-rate', String(r))
            }}
          />
          {!voiceOk && (
            <span className="text-micro text-warn-ink">
              还没拿到系统语音列表：可以直接点「读」试试，没声音就去 设置 → 时间和语言 → 语音 装一个中文语音包
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              ttsStop()
              setTtsOpen(false)
            }}
            className="ml-auto rounded-md px-2 py-0.5 text-ink-soft/85 hover:bg-surface hover:text-ink"
          >
            关
          </button>
        </div>
      )}
      {locateTerm && (
        <div className="flex items-center justify-between gap-2 border-b border-warn-line bg-warn-bg px-5 py-1.5 text-small text-warn-ink">
          <span className="min-w-0 truncate">
            从校验那边跳过来的：正文里已经选中「{locateTerm}」，改完记得存（Ctrl+S）。
          </span>
          <button
            onClick={() => setLocateTerm('')}
            className="shrink-0 rounded-md px-1.5 py-0.5 text-warn-ink-soft/80 hover:bg-warn-bg-strong hover:text-warn-ink"
          >
            知道了
          </button>
        </div>
      )}

      <div
        data-sheet={sheet === 'plain' ? undefined : sheet}
        className="paper-sheet flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-6 py-5 thin-scroll"
      >
        {/* AI 改写：只处理你选中的那一段，替换要你点，点完还能撤一步 */}
        {canEdit && ((aiReady && (sel || revised)) || revErr) ? (
          <div className="mx-auto mb-3 w-full shrink-0 space-y-2" style={{ maxWidth: `${paperW}px` }}>
            {revErr && (
              <div className="rounded-xl border border-warn-line-strong bg-warn-bg px-3 py-2 text-small text-warn-ink-soft">{revErr}</div>
            )}

            {aiReady && sel && !revised && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-line bg-surface/95 px-3 py-2 text-small text-ink-soft shadow-sm">
                <span className="text-ink">选中 {sel.text.trim().length} 字</span>
                <span>AI 只改写法，情节不动</span>
                <span className="ml-auto flex items-center gap-1.5">
                  {(['polish', 'dedupe', 'deai'] as ReviseMode[]).map((m) => (
                    <button
                      key={m}
                      onClick={() => doRevise(m)}
                      disabled={!!revising}
                      className="tap rounded-md border border-line px-2 py-1 text-small text-ink transition-colors hover:border-brand/40 hover:text-brand disabled:opacity-40"
                    >
                      {revising === m ? '改写中…' : REVISE_LABEL[m]}
                    </button>
                  ))}
                </span>
              </div>
            )}

            {revised && (
              <div className="space-y-2 rounded-xl border border-brand/30 bg-brand/5 px-3 py-2.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-small text-ink-soft">
                  <span className="font-semibold text-ink">{REVISE_LABEL[revised.mode]}结果</span>
                  <span>
                    改前 {revised.before.trim().length} 字 → 改后 {revised.after.trim().length} 字
                  </span>
                  <span className="ml-auto flex items-center gap-1.5">
                    {revised.cands.length > 1 && (
                      <button
                        onClick={nextCand}
                        className="tap rounded-md border border-line px-2 py-1 text-small text-ink transition-colors hover:border-brand/40 hover:text-brand"
                      >
                        换一条
                      </button>
                    )}
                    <button
                      onClick={applyRevise}
                      className="tap rounded-md bg-brand px-2.5 py-1 text-small text-white transition-opacity hover:opacity-90"
                    >
                      替换这一段
                    </button>
                    <button
                      onClick={() => setRevised(null)}
                      className="tap rounded-md px-2 py-1 text-small text-ink-soft hover:text-ink"
                    >
                      丢弃
                    </button>
                  </span>
                </div>
                <p className="whitespace-pre-wrap text-body leading-relaxed text-ink">{revised.after}</p>
                <p className="text-small text-ink-soft/85">
                  核对一遍再替换：人物、情节、先后顺序都不该变，只该变写法。
                </p>
              </div>
            )}


          </div>
        ) : null}

        {/* 底纹层与正文同框渲染同一份文本，换行交给浏览器 —— 手算像素矩形会差一两个像素。
            文字色透明、pointer-events 全关：一个像素都不许挡住输入。 */}
        <div className="relative mx-auto flex w-full min-w-0 flex-1 flex-col" style={{ maxWidth: `${paperW}px` }}>
          {segs.length > 0 && (
            <div aria-hidden className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
              <div
                ref={hlRef}
                data-testid="manuscript-marks"
                data-typeface={typeface === 'auto' ? undefined : typeface}
                className="paper-textarea whitespace-pre-wrap break-words text-transparent select-none"
                style={{ fontSize: `${fs}px`, lineHeight: lh, width: hlW ? `${hlW}px` : '100%' }}
              >
                {segs.map((sg) =>
                  sg.tone ? (
                    <span
                      key={`m${sg.start}`}
                      data-mark={sg.tone}
                      className={
                        sg.tone === 'find'
                          ? 'rounded-[2px] bg-brand/15'
                          : sg.tone === 'speak'
                            ? 'rounded-[2px] bg-brand/20 shadow-[inset_0_-2px_0_0_var(--color-brand)] [box-decoration-break:clone]'
                            : sg.tone === 'ann-drift'
                              ? 'bg-warn-bg/45 outline outline-1 outline-dashed outline-warn-ink/35 [box-decoration-break:clone]'
                              : 'bg-warn-bg/55 shadow-[inset_2px_0_0_0_var(--color-warn-ink)] [box-decoration-break:clone]'
                      }
                    >
                      {sg.text}
                    </span>
                  ) : (
                    <span key={`t${sg.start}`}>{sg.text}</span>
                  ),
                )}
              </div>
            </div>
          )}
        <textarea
          id="manuscript-body"
          aria-label="正文编辑区"
          readOnly={!canEdit}
          value={text}
          onChange={(e) => {
            onChange(e.target.value, (e.nativeEvent as InputEvent).isComposing)
            // 打字机模式：光标稳定停在视口 1/3 处。组合中不算（上屏前位置会跳）
            const composing = (e.nativeEvent as InputEvent).isComposing
            if (typewriter && !composing) {
              scrollTextareaTo(e.currentTarget, e.currentTarget.selectionStart ?? 0)
              /* 只按净增字数响：删字不响；粘贴一大段最多三声（见 lib/typeSound.ts 的 clicksFor） */
              const grew = e.target.value.length - text.length
              /* 朗读在播时不敲键声：两路声音叠在一起，听校对稿就变成噪音 */
              if (grew > 0 && !ttsPlaying) playClicks(grew, typeVol, typeVoice)
            }
          }}
          onKeyDown={(e) => {
            // Ctrl/⌘+Shift+Enter：插入场景分隔（不与保存/查找/撤销冲突）
            if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'Enter') {
              e.preventDefault()
              insertBreak()
              return
            }
            onRedo(e) // 先认 Ctrl+Shift+Z / Ctrl+Y；撤销那边会忽略带 Shift 的
            onUndo(e)
          }}
          /* 上屏前把「上一步」还原成组合开始时的文本，紧接着的 onChange 才会被记成一步 */
          onCompositionStart={() => {
            preCompose.current = latest.current
          }}
          /* 上屏落在这里：实测 Chromium 里上屏那条 input 的 isComposing 仍是 true，
             撤销与落库只能等 compositionend 之后做，否则上屏的字既不进栈也不进库 */
          onCompositionEnd={() => {
            if (!canEditRef.current) return
            const el = bodyEl()
            const v = el?.value ?? latest.current
            const prev = preCompose.current ?? latest.current
            preCompose.current = null
            if (prev !== v) {
              // 一次上屏就是一步；这里原来写死 50，中英混输会把栈提前砍掉四分之三
              pushUndo(prev, el?.selectionStart ?? 0, Math.abs(v.length - prev.length))
            }
            setText(v)
            latest.current = v
            window.clearTimeout(timer.current)
            timer.current = window.setTimeout(flush, 20)
          }}
          onSelect={readSel}
          onMouseUp={readSel}
          onKeyUp={readSel}
          onScroll={() => {
            touchPos()
            hlScroll()
          }}
          placeholder="正文。这一页只管写，校验和统计在别处。"
          /* 一行别拉太长：中文正文超过 40 来字眼睛就回行困难，这里限宽并居中 */
          data-typeface={typeface === 'auto' ? undefined : typeface}
          className="paper-textarea relative z-10 block min-h-[240px] w-full min-w-0 flex-1 resize-none border-0 bg-transparent text-ink outline-none placeholder:text-ink-soft/85"
          style={{ fontSize: `${fs}px`, lineHeight: lh }}
          spellCheck={false}
        />
        </div>
      </div>

      {/* 底栏分三组，别把五段数字排成一条：翻章 / 进度（百分比跟着条走）/ 字数（数字比单位重） / 保存状态 */}
      <div data-testid="ms-footer" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line bg-surface px-5 py-2.5">
        <div className="flex shrink-0 items-center gap-1">
          <Btn
            size="sm"
            icon
            aria-label="上一章"
            title="上一章"
            disabled={!hasPrev}
            onClick={onPrev}
            className="text-h3 leading-none disabled:opacity-25"
          >
            ‹
          </Btn>
          <Btn
            size="sm"
            icon
            aria-label="下一章"
            title="下一章"
            disabled={!hasNext}
            onClick={onNext}
            className="text-h3 leading-none disabled:opacity-25"
          >
            ›
          </Btn>
        </div>

        {pos && (
          <span
            className="shrink-0 text-small tabular-nums text-ink-soft/85 inline"
            title={`第 ${pos.at} 章 / 共 ${pos.total} 章`}
          >
            {pos.at}/{pos.total}
          </span>
        )}

        {/* 进度条这一段原来能被压到 1px：里面的条（min 24）和百分比（32）就溢出到字数上，
            「44%」直接压在「1,120」上（R2-4 实测量到重叠 36–51px）。给这一段一个 64px 的底线，
            宽度不够就让底栏换行，绝不重叠 */}
        <div className="flex min-w-[64px] flex-1 items-center gap-2">
          <div className="h-1.5 min-w-6 flex-1 overflow-hidden rounded-full bg-line">
            <div
              className={`h-full min-w-[2px] rounded-full ${rawPct > 100 ? 'bg-danger-dot' : 'bg-brand'}`}
              style={{ width: `${Math.min(100, pct)}%` }}
            />
          </div>
          <span
            data-testid="manuscript-goal"
            title={chapter.wordTarget ? `目标 ${chapter.wordTarget.toLocaleString()} 字 · 现在 ${words.toLocaleString()} 字` : '这一章还没设目标字数'}
            className={`shrink-0 whitespace-nowrap text-right text-small tabular-nums ${goal.over ? 'text-danger-ink' : 'text-ink-soft/85'} ${rawPct > 200 ? '' : 'w-8'}`}
          >
            {goal.label}
          </span>
        </div>

        <div className="shrink-0 whitespace-nowrap text-small tabular-nums text-ink-soft/85">
          <span
            data-testid="manuscript-words"
            title={`含标点、不含空格（不含标点 ${countWordsNoPunct(text).toLocaleString()} 字）· 与平台后台口径可能略有差异`}
            className="text-body font-medium text-ink"
          >
            {words.toLocaleString()}
          </span>
          <span className="mx-0.5 text-ink-soft/85">/</span>
          {chapter.wordTarget ? chapter.wordTarget.toLocaleString() : '未设目标'}
          <span className="ml-0.5">字</span>
          <span
            className="ml-2 text-brand inline"
            title={`本轮 ${formatDuration(sessionElapsed)} · 平均 ${sessionSpeed} 字/分（只在本机内存里算，不落库）`}
          >
            {/* 「本轮」两个字不藏：藏了只剩一个 +0，作者看不出这是什么；挤的时候只去掉空格 */}
            <span className={footTight ? '' : 'mr-1'}>本轮</span>
            {sessionDelta < 0 ? '−' : '+'}{Math.abs(sessionDelta).toLocaleString()}
            {/* 底栏按「实际能用的宽度」降级，不看窗口宽：1280 开着随查只剩 556px，
                底栏会挤成三行（99px）。本轮时长与速度是写完之后回看的，不是写作时盯的，
                挤的时候收进 title；宽的时候照常显示 */}
            <span className={`ml-1 text-ink-soft/60 ${footTight ? 'hidden' : 'inline'}`}>· {formatDuration(sessionElapsed)} · {sessionSpeed} 字/分</span>
          </span>
          {/* E-5 区间带：目标条回答「离我自己定的目标多远」，区间带回答「在平台眼里算不算一章」 */}
          <span
            data-testid="word-band"
            data-state={band.state}
            title={`本书区间 ${band.lo.toLocaleString()}–${band.hi.toLocaleString()} 字/章（单章目标 ${bandTarget.toLocaleString()} 的 0.8–1.6 倍）；本章 ${words.toLocaleString()} 字，${band.label}`}
            className="ml-2 inline-flex shrink-0 items-center gap-1"
          >
            <span
              className={`text-micro ${
                band.state === 'short' ? 'text-warn-ink-soft' : band.state === 'long' ? 'text-warn-ink-soft' : 'text-success-ink'
              }`}
            >
              {band.label}
            </span>
            <span aria-hidden className="relative h-1 w-12 overflow-hidden rounded-full bg-line">
              <span
                className="absolute inset-y-0 bg-success-dot/30"
                style={{ left: `${band.loPct * 100}%`, width: `${(band.hiPct - band.loPct) * 100}%` }}
              />
              <span
                className="absolute inset-y-0 w-[2px] rounded-full bg-ink"
                style={{ left: `calc(${band.pct * 100}% - 1px)` }}
              />
            </span>
          </span>
          {/* E-8 今日：与顶栏、运营台账同一个数（都读 opsDaily + 日更目标），不再多一个计数器 */}
          <span
            data-testid="today-words"
            title={
              today.goal > 0
                ? `今天已写 ${today.words.toLocaleString()} 字，日更目标 ${today.goal.toLocaleString()} 字（与顶栏同一个数）`
                : `今天已写 ${today.words.toLocaleString()} 字；还没设日更目标`
            }
            className="ml-2 shrink-0 whitespace-nowrap text-small tabular-nums text-ink-soft/85"
          >
            今日 {today.words.toLocaleString()}
            {today.goal > 0 && <span className="text-ink-soft/60"> / {today.goal.toLocaleString()}</span>}
          </span>
        </div>

        <button
          onClick={() => void openHist()}
          title="看这一章的历史版本"
          className="shrink-0 whitespace-nowrap text-right text-small tabular-nums text-ink-soft/85 transition-colors hover:text-brand"
        >
          <span
            aria-hidden
            data-testid="save-dot"
            data-state={saving ? 'saving' : saveFailed ? 'failed' : shownSavedAt ? 'saved' : 'idle'}
            className={`mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle ${
              saving ? 'animate-pulse bg-warn-dot' : saveFailed ? 'bg-danger-dot' : shownSavedAt ? 'bg-success-dot' : 'bg-line'
            }`}
          />
          {saving ? '保存中…' : saveFailed ? '没存上 · 点此重试' : shownSavedAt ? `已存 ${new Date(shownSavedAt).toLocaleTimeString('zh-CN', { hour12: false })}` : '未改动'}
          <span className="ml-1 text-ink-soft/85">· 历史</span>
        </button>
        <button
          onClick={() => {
            const el = bodyEl()
            const at = el?.selectionStart ?? 0
            const hit = bands.length ? bandAt(bands.filter((b) => b.tone === 'ann' || b.tone === 'ann-drift'), at) : null
            setAnnOpen(true)
            if (hit?.key) {
              setTimeout(() => document.getElementById(`ann-${hit.key}`)?.scrollIntoView({ block: 'center' }), 80)
            }
          }}
          title="本章批注"
          className="shrink-0 whitespace-nowrap text-right text-small tabular-nums text-ink-soft/85 transition-colors hover:text-brand"
        >
          批注{(annotations && annotations.length > 0) ? ` ${annotations.length}` : ''}
        </button>
      </div>
      </div>
      {asideShown && aside}

      {histOpen && (
        <Dialog
          label="历史版本"
          onClose={() => setHistOpen(false)}
          panelClassName="max-h-[72vh] w-full max-w-md overflow-y-auto rounded-2xl border border-line bg-surface pb-3 shadow-2xl thin-scroll"
        >
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-surface px-4 py-2.5">
              <span className="text-body font-medium">第 {chapter.index} 章 · 历史版本</span>
              <button
                onClick={() => setHistOpen(false)}
                className="tap rounded-md px-2 py-1 text-small text-ink-soft hover:bg-paper-deep hover:text-ink"
              >
                收起
              </button>
            </div>
            {compareSnap && (
              <div className="border-b border-line/60 px-4 py-3">
                <div className="flex items-baseline justify-between text-small text-ink-soft/85">
                  <span>对照：历史版 → 当前版</span>
                  <span>新增 {compareSummary.added} 段 · 删掉 {compareSummary.removed} 段</span>
                </div>
                <DiffLines rows={compareRows} />
              </div>
            )}
            {/* 任选两版逐段对照：不局限于「历史 vs 当前」，任意两版都能比 */}
            {snaps.length >= 2 && (
              <div className="border-b border-line/60 px-4 py-3">
                <div className="text-small text-ink-soft/85">任选两版对照（自动按时间：旧 → 新）</div>
                <div className="mt-2 flex items-center gap-2">
                  <Select
                    compact
                    aria-label="对照的旧版"
                    value={pairA ?? ''}
                    onChange={(e) => setPairA(e.target.value ? Number(e.target.value) : null)}
                    className="h-8 min-w-0 flex-1 rounded-md border border-line bg-surface px-1.5 text-small text-ink"
                  >
                    <option value="">选一版…</option>
                    {snaps.map((s) => (
                      <option key={s.id} value={s.id}>
                        {new Date(s.at).toLocaleString('zh-CN', {
                          month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
                        })} · {s.reason}
                      </option>
                    ))}
                  </Select>
                  <span className="shrink-0 text-ink-soft/60">→</span>
                  <Select
                    compact
                    aria-label="对照的新版"
                    value={pairB ?? ''}
                    onChange={(e) => setPairB(e.target.value ? Number(e.target.value) : null)}
                    className="h-8 min-w-0 flex-1 rounded-md border border-line bg-surface px-1.5 text-small text-ink"
                  >
                    <option value="">选一版…</option>
                    {snaps.map((s) => (
                      <option key={s.id} value={s.id}>
                        {new Date(s.at).toLocaleString('zh-CN', {
                          month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
                        })} · {s.reason}
                      </option>
                    ))}
                  </Select>
                </div>
                {pairDiff && (
                  <>
                    <div className="mt-2 text-small text-ink-soft/85">
                      {new Date(pairDiff.older.at).toLocaleString('zh-CN', { hour12: false })} →{' '}
                      {new Date(pairDiff.newer.at).toLocaleString('zh-CN', { hour12: false })} · 新增{' '}
                      {pairDiff.summary.added} 段 · 删掉 {pairDiff.summary.removed} 段
                    </div>
                    <DiffLines rows={pairDiff.rows} />
                  </>
                )}
              </div>
            )}
            {snaps.length === 0 ? (
              <p className="px-4 py-7 text-center text-small leading-relaxed text-ink-soft/85">
                还没有留过版本。
                <br />
                手动保存、或者一次删掉一大段时，这里会多一版。
              </p>
            ) : (
              <div>
                {groupSnaps(snaps).map((g) => (
                  <div key={g.label}>
                    <div className="sticky top-0 z-[1] border-y border-line/60 bg-paper/95 px-4 py-1 text-small text-ink-soft/85 backdrop-blur">
                      {g.label} · {g.rows.length} 版
                    </div>
                    <ul className="divide-y divide-line/60">
                      {g.rows.map((s) => (
                  <li key={s.id} className="px-4 py-2.5">
                    <div className="flex items-baseline gap-2 text-small">
                      <span className="shrink-0 tabular-nums text-ink">
                        {new Date(s.at).toLocaleString('zh-CN', {
                          month: '2-digit',
                          day: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: false,
                        })}
                      </span>
                      <span className="min-w-0 truncate text-small text-ink-soft/85">{s.reason}</span>
                      <span className="ml-auto shrink-0 tabular-nums text-small text-ink-soft/85">
                        {s.words.toLocaleString()} 字
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-small leading-relaxed text-ink-soft/85">
                      {s.content.trim().slice(0, 90) || '（空）'}
                    </p>
                    <div className="mt-1.5 flex items-center justify-end gap-2">
                      <button
                        onClick={() => setCompareId(compareId === s.id ? null : s.id!)}
                        className="rounded-md border border-line/70 px-2 py-0.5 text-small text-ink-soft transition-colors hover:border-brand/40 hover:text-brand"
                      >
                        {compareId === s.id ? '退出对照' : '对照'}
                      </button>
                      {canEdit && confirmId === s.id && (
                        <span className="text-small text-danger-ink/80">当前这版会先存下</span>
                      )}
                      {canEdit && (
                        <button
                          onClick={() => (confirmId === s.id ? void restoreSnap(s) : setConfirmId(s.id!))}
                          className={`rounded-md px-2 py-0.5 text-small transition-colors ${
                            confirmId === s.id
                              ? 'bg-danger-solid text-white'
                              : 'border border-line/70 text-ink-soft hover:border-brand/40 hover:text-brand'
                          }`}
                        >
                          {confirmId === s.id ? '确认恢复' : '恢复这一版'}
                        </button>
                      )}
                    </div>
                  </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
            {snaps.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/60 px-4 py-2 text-small text-ink-soft/85">
                <span>
                  手动留 {SNAPSHOT_KEEP} · 自动留 {AUTO_SNAP_KEEP} · 危险操作不限量（一周后按周折叠）
                </span>
                <button
                  onClick={() => {
                    if (!clearArmed) {
                      setClearArmed(true)
                      return
                    }
                    setClearArmed(false)
                    void (async () => {
                      const n = await clearOldAutoSnapshots(chapter.id!)
                      setSnaps(await listSnapshots(chapter.id!))
                      toast(n ? `清掉了 ${n} 条 30 天前的自动存档` : '没有 30 天前的自动存档', n ? 'ok' : 'info')
                    })()
                  }}
                  title="只清机器自动留的，手动存档和危险操作留底都不动"
                  className={`rounded-md border px-2 py-0.5 transition-colors ${clearArmed ? 'border-danger-line-strong bg-danger-bg text-danger-ink-strong' : 'border-line/70 text-ink-soft hover:border-brand/40 hover:text-brand'}`}
                >
                  {clearArmed ? '确认清理（30 天前的自动存档）' : '清理 30 天前的自动存档'}
                </button>
              </div>
            )}
        </Dialog>
      )}

      {annOpen && (
        <Dialog
          label="本章批注"
          onClose={() => setAnnOpen(false)}
          panelClassName="max-h-[72vh] w-full max-w-md overflow-y-auto rounded-2xl border border-line bg-surface pb-3 shadow-2xl thin-scroll"
        >
            <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-line bg-surface px-4 py-2.5">
              <span className="text-body font-medium">第 {chapter.index} 章 · 批注</span>
              {focusAnn != null && (
                <Link to="/team" className="text-small text-brand hover:underline" title="回到评审收件箱">
                  ← 返回评审台
                </Link>
              )}
              <div className="flex items-center gap-2">
                <div className="flex rounded-md border border-line/70 p-0.5 text-small" role="group" aria-label="批注筛选">
                  <button
                    onClick={() => setAnnFilter('all')}
                    aria-pressed={annFilter === 'all'}
                    className={`tap rounded px-2 py-0.5 ${annFilter === 'all' ? 'bg-brand/10 text-brand' : 'text-ink-soft hover:text-ink'}`}
                  >
                    全部{(annotations?.length ?? 0) > 0 ? ` ${annotations!.length}` : ''}
                  </button>
                  <button
                    onClick={() => setAnnFilter('open')}
                    aria-pressed={annFilter === 'open'}
                    className={`tap rounded px-2 py-0.5 ${annFilter === 'open' ? 'bg-brand/10 text-brand' : 'text-ink-soft hover:text-ink'}`}
                  >
                    只看未处理{(annotations ?? []).filter(isOpen).length > 0 ? ` ${(annotations ?? []).filter(isOpen).length}` : ''}
                  </button>
                </div>
                <button
                  onClick={() => setAnnOpen(false)}
                  className="tap rounded-md px-2 py-1 text-small text-ink-soft hover:bg-paper-deep hover:text-ink"
                >
                  收起
                </button>
              </div>
            </div>

            <div className="border-b border-line/60 px-4 py-3">
              <div className="mb-1.5 text-small text-ink-soft/85">
                {sel ? `已选中 ${sel.end - sel.start} 字：${sel.text.slice(0, 24)}…` : '先在正文里圈一段文字'}
              </div>
              <Textarea
                rows={3}
                value={annBody}
                onChange={(e) => setAnnBody(e.target.value)}
                placeholder="这条批注想提醒自己什么？"
              />
              <div className="mt-2 flex justify-end">
                <Btn variant="primary" size="sm" onClick={() => void saveAnnotation()}>
                  记下批注
                </Btn>
              </div>
            </div>

            {(() => {
              const shown = (annotations ?? []).filter((a) => annFilter === 'all' || isOpen(a))
              if (!annotations || annotations.length === 0) {
                return (
                  <p className="px-4 py-7 text-center text-small leading-relaxed text-ink-soft/85">
                    还没有批注。圈一段正文，写一句提醒，存在本章里。
                  </p>
                )
              }
              if (shown.length === 0) {
                return (
                  <p className="px-4 py-7 text-center text-small leading-relaxed text-ink-soft/85">
                    没有未处理的批注，都处理完了。
                  </p>
                )
              }
              return (
              <ul className="divide-y divide-line/60">
                {shown.map((a) => {
                  const alive = anchorAlive(latest.current, a)
                  const open = isOpen(a)
                  return (
                    <li
                      key={a.id}
                      id={`ann-${a.id}`}
                      className={`px-4 py-2.5 ${focusAnn === a.id ? 'bg-brand/[0.06] ring-1 ring-inset ring-brand/25' : ''}`}
                    >
                      <div className="flex flex-wrap items-baseline gap-2 text-small">
                        <Badge tone={alive ? 'brand' : 'warn'}>{alive ? '锚点在位' : '已漂移'}</Badge>
                        <Badge tone={open ? 'warn' : 'muted'}>{open ? '待处理' : '已处理'}</Badge>
                        <span className="min-w-0 flex-1 truncate text-small text-ink-soft/85">{authorLabel(a)}</span>
                      </div>
                      <p className="mt-1 truncate text-small text-ink-soft/85">「{(a.anchor ?? '').slice(0, 24)}」</p>
                      <p className="mt-1 text-small leading-relaxed text-ink">{a.body || '（这条批注没有留下正文）'}</p>
                      {a.reply && (
                        <div className="mt-1.5 rounded-lg border border-line/70 bg-paper/60 px-2.5 py-2 text-small leading-relaxed text-ink-soft">
                          <span className="font-medium text-ink">{a.replyBy || '本机'} 回复：</span>
                          {a.reply}
                        </div>
                      )}
                      {replyFor === a.id && (
                        <div className="mt-1.5">
                          <Textarea
                            rows={2}
                            value={replyBody}
                            onChange={(e) => setReplyBody(e.target.value)}
                            placeholder="回一句：改了什么，或者为什么先不改"
                          />
                          <div className="mt-1 flex justify-end gap-2">
                            <button
                              onClick={() => {
                                setReplyFor(null)
                                setReplyBody('')
                              }}
                              className="rounded-md border border-line/70 px-2 py-0.5 text-small text-ink-soft"
                            >
                              取消
                            </button>
                            <button
                              onClick={() => void saveReply(a)}
                              className="rounded-md bg-brand px-2 py-0.5 text-small text-paper"
                            >
                              记下回复
                            </button>
                          </div>
                        </div>
                      )}
                      <div className="mt-1.5 flex flex-wrap items-center justify-end gap-2">
                        <button
                          onClick={() => jumpToAnn(a)}
                          className="rounded-md border border-line/70 px-2 py-0.5 text-small text-ink-soft hover:border-brand/40 hover:text-brand"
                        >
                          定位
                        </button>
                        <button
                          onClick={() => {
                            setReplyFor(replyFor === a.id ? null : a.id!)
                            setReplyBody(a.reply ?? '')
                          }}
                          className="rounded-md border border-line/70 px-2 py-0.5 text-small text-ink-soft hover:border-brand/40 hover:text-brand"
                        >
                          {a.reply ? '改回复' : '回复'}
                        </button>
                        <button
                          onClick={() => void toggleAnnStatus(a)}
                          className="rounded-md border border-line/70 px-2 py-0.5 text-small text-ink-soft hover:border-brand/40 hover:text-brand"
                        >
                          {open ? '标记已处理' : '重新打开'}
                        </button>
                        {annConfirmId === a.id ? (
                          <button
                            onClick={() => void deleteAnn(a.id!)}
                            className="rounded-md bg-danger-solid px-2 py-0.5 text-small text-white"
                          >
                            确认删除
                          </button>
                        ) : (
                          <button
                            onClick={() => setAnnConfirmId(a.id!)}
                            className="rounded-md border border-line/70 px-2 py-0.5 text-small text-ink-soft hover:border-brand/40 hover:text-brand"
                          >
                            删除
                          </button>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
              )
            })()}
        </Dialog>
      )}
    </div>
  )
}

/** 一组互斥的排版按钮：选中的那格高亮，值存 localStorage */
/** 随查栏的一张卡（9-4）：标题行点了就折，折叠态由调用方存 nf:aside-cards */
function AsideCard({
  id,
  title,
  count,
  link,
  collapsed,
  onToggle,
  children,
}: {
  id: string
  title: string
  count?: number
  link?: { to: string; text: string }
  collapsed: boolean
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <section data-card={id} className="mx-2.5 mt-2.5 rounded-xl border border-line/60 bg-surface/45">
      <div className="flex items-center justify-between gap-1 py-2 pl-2.5 pr-3">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          aria-controls={`aside-body-${id}`}
          title={collapsed ? '展开这一卡' : '收起这一卡'}
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded text-left text-small text-ink-soft/85 hover:text-ink"
        >
          <svg
            width="10"
            height="10"
            viewBox="0 0 10 10"
            aria-hidden
            className={`shrink-0 transition-transform ${collapsed ? '-rotate-90' : ''}`}
          >
            <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
          <span className="truncate">{title}</span>
          {count != null && <span className="shrink-0 tabular-nums text-ink-soft/70">{count}</span>}
        </button>
        {link && (
          <Link to={link.to} className="shrink-0 text-small text-brand hover:underline">
            {link.text}
          </Link>
        )}
      </div>
      {!collapsed && (
        <div id={`aside-body-${id}`} className="px-3 pb-2.5">
          {children}
        </div>
      )}
    </section>
  )
}

/** 段距预览用的样例：三段短句，一看就知道段间有没有空行 */
export const GAP_SAMPLE = '他把门推开。\n风灌进来。\n没人应声。'

/** 一组互斥的字符串档位（字体 / 纸色 / 段距），和 TypeGroup 一个模子，只是值是字符串 */
function SegGroup<T extends string>({
  label,
  value,
  opts,
  onPick,
}: {
  label: string
  value: T
  opts: [T, string][]
  onPick: (v: T) => void
}) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-ink-soft/85">{label}</span>
      <div className="flex overflow-hidden rounded-md border border-line/70">
        {opts.map(([v, t]) => {
          const on = v === value
          return (
            <button
              key={v}
              onClick={() => onPick(v)}
              aria-pressed={on}
              className={`px-1.5 py-0.5 transition-colors ${
                on ? 'bg-brand/10 text-brand' : 'text-ink-soft/85 hover:bg-surface hover:text-ink'
              }`}
            >
              {t}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function TypeGroup({
  label,
  value,
  opts,
  unit,
  onPick,
}: {
  label: string
  value: number
  opts: number[]
  unit?: string
  onPick: (v: number) => void
}) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-ink-soft/85">{label}</span>
      <div className="flex overflow-hidden rounded-md border border-line/70">
        {opts.map((o) => {
          const on = Math.abs(o - value) < 0.001
          return (
            <button
              key={o}
              onClick={() => onPick(o)}
              aria-pressed={on}
              className={`px-1.5 py-0.5 tabular-nums transition-colors ${
                on ? 'bg-brand/10 text-brand' : 'text-ink-soft/85 hover:bg-surface hover:text-ink'
              }`}
            >
              {o}
              {unit && <span className="ml-[1px] text-small opacity-60">{unit}</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}


/** 目录一行的固定高度：占位行要按它算，2000 章才不会靠全量 DOM 撑出来 */
const LIST_ROW = 32
const LIST_HEAD = 28
/** 一屏先铺这么多行，滚动时按窗口换 */
const LIST_WIN = 60
const LIST_PAD = 8

/**
 * 目录的一行。用 memo 顶住父组件的重渲染：
 * 打字时只有「字数真变了」那一章会拿到新对象（queries 里复用了没变的行），
 * 其余行 props 引用不变，React 直接跳过 —— 1500 章不至于每个字都重排一遍。
 */
const ChapterListItem = memo(
  function ChapterListItem({
    c,
    active,
    onPick,
  }: {
    c: ChapterBrief
    active: boolean
    onPick: (id: number) => void
  }) {
    /* 状态不能只靠颜色：色弱、灰度截图、深色底下都分不出来。
       左边一条 2px 竖条 —— 定稿实心品牌色 / 草稿灰色实心 / 空章虚线；读屏另有状态词。 */
    const done = isDone(c.status)
    const empty = !c.wordCount
    const stateWord = done ? '已完稿' : empty ? '空章' : '草稿'
    return (
      <button
        id={`ch-opt-${c.chapterId}`}
        tabIndex={-1}
        role="option"
        aria-selected={active}
        title={`第 ${c.index} 章 ${c.title || '未命名'}`}
        aria-label={`第 ${c.index} 章 ${c.title || '未命名'}，${stateWord}，${c.wordCount ? `${c.wordCount} 字` : '还没写'}`}
        data-active={active}
        data-state={done ? 'done' : empty ? 'empty' : 'draft'}
        onClick={() => onPick(c.chapterId)}
        style={{ height: LIST_ROW }}
        className={`flex w-full items-center gap-2 rounded-lg px-2 text-left transition-[color,background-color,border-color,box-shadow,transform,opacity] ${active ? 'bg-surface shadow-sm' : 'hover:bg-surface/60'}`}
      >
        {done ? (
          <span aria-hidden className="h-4 w-[2px] shrink-0 rounded-full bg-brand" />
        ) : empty ? (
          <span aria-hidden className="h-4 w-0 shrink-0 border-l-2 border-dashed border-ink-soft/45" />
        ) : (
          <span aria-hidden className="h-4 w-[2px] shrink-0 rounded-full bg-ink-soft/30" />
        )}
        <span className="w-6 shrink-0 text-small text-ink-soft/85">{c.index}</span>
        <span className="min-w-0 flex-1 truncate text-small">{c.title || '未命名'}</span>
        <span className="w-11 shrink-0 text-right text-small tabular-nums text-ink-soft/85">
          {c.wordCount ? c.wordCount.toLocaleString() : '—'}
        </span>
      </button>
    )
  },
)

/**
 * 章节目录：只渲染视口附近的一截。
 * 2000 章全量铺要挂两千个 button，每次进正文都要重排一遍；这里按固定行高建前缀和，
 * 上下各留一条撑高占位，滚动时二分找首行。
 */
function ChapterList({
  groups,
  hasVols,
  activeId,
  onPick,
  onKeyDown,
}: {
  groups: VolumeGroup<ChapterBrief>[]
  hasVols: boolean
  activeId: number
  onPick: (id: number) => void
  onKeyDown: (e: GridKey) => void
}) {
  // 卷头 key 用卷 id，不用显示名：两卷同名（或都叫「未分卷」）时，同名 key 会让 React
  // 复用错行、把某一卷的展开/高亮状态串到另一卷上。
  type Slot = { kind: 'head'; key: string; label: string; n: number } | { kind: 'row'; c: ChapterBrief }
  const ref = useRef<HTMLDivElement>(null)
  /* onPick 是父组件每次渲染新建的箭头函数；行组件要 memo 就必须拿到稳定引用，
     否则每一行的 props 都在变，memo 等于没写。 */
  const pickRef = useRef(onPick)
  pickRef.current = onPick
  const pickStable = useCallback((id: number) => pickRef.current(id), [])
  /* 结构签名：把「行上真正会显示的东西」压成一个串。
     内容没变就复用上次的 slots，1500 行不用每次重铺；字数变了签名就变，该刷还是刷。 */
  const sig = useMemo(
    () =>
      groups
        .map((g) => `${g.volume?.id ?? 'none'}:${g.chapters.map((c) => `${c.chapterId},${c.wordCount},${c.status},${c.title}`).join(';')}`)
        .join('|'),
    [groups],
  )
  const slots = useMemo(() => {
    const out: Slot[] = []
    for (const g of groups) {
      if (hasVols) out.push({ kind: 'head', key: String(g.volume?.id ?? 'none'), label: g.volume ? volumeLabel(g.volume) : '未分卷', n: g.chapters.length })
      for (const c of g.chapters) out.push({ kind: 'row', c })
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, hasVols])
  const tops = useMemo(() => {
    const t = [0]
    let h = 0
    for (const s of slots) {
      h += s.kind === 'head' ? LIST_HEAD : LIST_ROW
      t.push(h)
    }
    return t
  }, [slots])
  const [win, setWin] = useState({ s: 0, e: LIST_WIN })
  const ws = Math.min(win.s, slots.length)
  const we = Math.min(Math.max(win.e, ws), slots.length)

  const toActive = () => {
    const idx = slots.findIndex((s) => s.kind === 'row' && s.c.chapterId === activeId)
    if (idx < 0) return -1
    setWin((w) => (idx >= w.s && idx < w.e ? w : { s: Math.max(0, idx - 8), e: idx + LIST_WIN }))
    return idx
  }

  // 首次挂载（含换搜索词后重挂）：直接定位当前章，别让作者自己去翻
  useEffect(() => {
    if (toActive() < 0) return
    requestAnimationFrame(() =>
      ref.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' }),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /* 换章（键盘、翻页、跳章）跟到眼前 —— 依赖只有 activeId。
     原来把 slots 也列进依赖：打字让字数变 → slots 变 → 这里把列表拽回当前章，
     作者滚到别处看设定，打一个字就跳回去。抢滚动就是这一行。 */
  useEffect(() => {
    if (toActive() < 0) {
      setWin({ s: 0, e: LIST_WIN })
      return
    }
    requestAnimationFrame(() =>
      ref.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' }),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId])

  // 结构变了（换筛选 / 搜索 / 分卷）：当前章可能被筛掉，窗口回顶，列表不至于看着是空的
  useEffect(() => {
    const idx = slots.findIndex((s) => s.kind === 'row' && s.c.chapterId === activeId)
    if (idx < 0) setWin({ s: 0, e: LIST_WIN })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig])

  const onScroll = () => {
    const el = ref.current
    if (!el) return
    const top = el.scrollTop - LIST_PAD
    const bottom = top + el.clientHeight
    let lo = 0
    let hi = slots.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (tops[mid + 1] <= top) lo = mid + 1
      else hi = mid
    }
    let end = lo
    while (end < slots.length && tops[end] < bottom + LIST_ROW * 6) end++
    const s = Math.max(0, lo - 6)
    setWin((w) => (w.s === s && w.e === end ? w : { s, e: end }))
  }

  const topH = tops[ws]
  const botH = Math.max(0, tops[slots.length] - tops[we])

  return (
    <div
      ref={ref}
      tabIndex={0}
      role="listbox"
      aria-label="章节列表（↑↓ 选择，回车进正文）"
      aria-activedescendant={(() => {
        const i = slots.findIndex((s) => s.kind === 'row' && s.c.chapterId === activeId)
        return activeId != null && i >= ws && i < we ? `ch-opt-${activeId}` : undefined
      })()}
      onKeyDown={onKeyDown}
      onScroll={onScroll}
      onFocus={(e) => {
        // 从别处 Tab 进来时，先把当前章滚到眼前
        if (e.target === e.currentTarget)
          ref.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' })
      }}
      className="min-h-0 flex-1 overflow-y-auto p-2 thin-scroll outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/40"
    >
      {topH > 0 && <div aria-hidden style={{ height: topH }} />}
      {slots.slice(ws, we).map((s) =>
        s.kind === 'head' ? (
          <div
            key={'h-' + s.key}
            style={{ height: LIST_HEAD }}
            className="flex items-center justify-between gap-2 px-2 text-small text-ink-soft/85"
          >
            <span className="min-w-0 truncate font-medium">{s.label}</span>
            <span className="shrink-0 tabular-nums">{s.n} 章</span>
          </div>
        ) : (
          <ChapterListItem
            key={s.c.chapterId}
            c={s.c}
            active={s.c.chapterId === activeId}
            onPick={pickStable}
          />
        ),
      )}
      {botH > 0 && <div aria-hidden style={{ height: botH }} />}
    </div>
  )
}

function ManuscriptInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  /** 身份从 localStorage 读，别的窗口/设置页改了这边跟着变，不用刷新 */
  const role = useRole()
  /** 正文是创作产物：只有作者能写；编辑/运营/只读只能看和批注 */
  const canEdit = can(role, 'edit')

  const [params, setParams] = useSearchParams()
  const targetIndex = params.get('index')
  const hitTerm = params.get('hit')
  /** 评审台带过来的批注 id：到了这一章就把面板打开 */
  const focusAnn = Number(params.get('ann') || 0) || undefined
  const [activeId, setActiveId] = useState<number | null>(null)
  /** 带上目标章号一起记：换到别的章就不能再拿这个词去定位 */
  const [locate, setLocate] = useState<{ index: number; term: string } | null>(null)

  /** 专注：章节列表也让位，屏幕上只剩这一章 */
  const [zen, setZen] = useState(false)
  /** 目录筛选：六十章的长篇，找「还没写的」比从头翻快 */
  const [filter, setFilter] = useState<'all' | 'empty' | 'draft' | 'done'>('all')
  const [q, setQ] = useState('')

  /**
   * 目录只读投影：标题 / 状态 / 字数都在投影里，不再把全书正文端进内存。
   * liveQuery 只盯 chapterMeta 表，正文改了它看不见；用脏标记订阅补一刀，
   * 200ms 合并一次 —— 打字时不至于每落一次库就重算一遍目录。
   */
  const [rev, setRev] = useState(0)
  useEffect(() => {
    let t: number | undefined
    const off = onChapterMetaDirty((pid) => {
      if (pid !== projectId || t) return
      t = window.setTimeout(() => {
        t = undefined
        setRev((v) => v + 1)
      }, 200)
    })
    return () => {
      off()
      if (t) window.clearTimeout(t)
    }
  }, [projectId])
  const metas = useLiveQuery(() => chapterMetaOf(projectId), [projectId, rev])
  const project = useLiveQuery(() => projectById(projectId), [projectId])
  const volumes = useLiveQuery(
    () => db.volumes.where('projectId').equals(projectId).toArray(),
    [projectId],
  )

  /** 投影已按 index 排好，这里不再排一遍 */
  const sorted = metas ?? []

  /** 当前章：可能还是 undefined（投影还没到 / 空书） */
  const activeMaybe = sorted.find((c) => c.chapterId === activeId) ?? sorted[0]

  /** 正文只取这一章：目录已经知道 id，不必把全书正文搬进来 */
  const activeRow = useLiveQuery(
    () => (activeMaybe ? db.chapters.get(activeMaybe.chapterId) : undefined),
    [activeMaybe?.chapterId],
  )

  /* 目录筛选与分卷：必须放在任何 early return 之前 —— 它们是 useMemo，
     跟着「加载中 → 有数据」两次渲染走不同分支，React 会直接报「hook 数量不一致」。 */
  // 搜「第12章」「12章」和搜「12」一视同仁；作者不会记得搜索框只认裸数字
  const kw = chapterQuery(q)
  /* 这两步都是全书遍历：1500 章时每换一次引用就是 3000 次回调。
     打字会刷新字数（rev 每 200ms 动一次），不挂 memo 就是每 200ms 重排一遍目录。 */
  const navList = useMemo(
    () =>
      sorted.filter((c) => {
        if (filter === 'empty' && c.wordCount > 0) return false
        if (filter === 'draft' && (isDone(c.status) || c.wordCount === 0)) return false
        if (filter === 'done' && !isDone(c.status)) return false
        if (kw && !`${c.index} ${c.title ?? ''}`.toLowerCase().includes(kw)) return false
        return true
      }),
    [sorted, filter, kw],
  )
  const groups = useMemo(() => groupByVolume(navList, volumes ?? []), [navList, volumes])


  /** 上次写到第几章：从侧栏点「正文」进来、或者刷新，都回到那一章 */
  const lastKey = `nf:lastChapter:${projectId}`

  useEffect(() => {
    if (!sorted.length) return
    if (targetIndex) {
      const found = sorted.find((c) => c.index === Number(targetIndex))
      if (found) {
        setActiveId(found.chapterId)
        if (hitTerm) setLocate({ index: found.index, term: hitTerm })
        // 定位词用一次就够；章号留在 URL 里 —— 刷新、回退、把链接发给别人，都停在原处
        if (hitTerm) {
          const keep = new URLSearchParams(params)
          keep.delete('hit')
          setParams(keep, { replace: true })
        }
        return
      }
    }
    if (!activeId || !sorted.some((c) => c.chapterId === activeId)) {
      const last = Number(safeGet(lastKey) || '')
      const back = sorted.find((c) => c.index === last)
      setActiveId(back ? back.chapterId : sorted[0].chapterId)
    }
  }, [sorted, targetIndex, hitTerm, activeId, setParams, params, lastKey])



  if (!metas) return <PageSkeleton main="h-72" rows={3} />

  if (!sorted.length) {
    return (
      <EmptyHint>
        还没有章节。
        <Link to="/chapters" className="ml-1 font-medium text-brand underline">
          先去细纲加一章
        </Link>
      </EmptyHint>
    )
  }

  const active = activeMaybe!
  const activeIdx = sorted.findIndex((c) => c.chapterId === active.chapterId)
  const prev = activeIdx > 0 ? sorted[activeIdx - 1] : null
  const next = activeIdx >= 0 && activeIdx < sorted.length - 1 ? sorted[activeIdx + 1] : null
  /* 切章的唯一出口：当前章、地址栏、上次章三处一起改。
     原来只有「细纲跳过来」带 index、跳完还把 URL 清空，刷新必然回到第 1 章。 */
  const pick = (id: number) => {
    // 切章前先把内存里的字发起落库，不等 20ms 防抖：
    // 打完最后一个字立刻点目录，卸载会把那个定时器清掉，这一句就只剩救生圈里的副本了。
    void flushAllWrites()
    setActiveId(id)
    const idx = sorted.find((c) => c.chapterId === id)?.index
    if (idx == null) return
    safeSet(lastKey, String(idx))
    setParams(
      (prev) => {
        const n = new URLSearchParams(prev)
        n.delete('hit') // 定位词只认一次，留着会让每次刷新都重新选中它
        n.set('index', String(idx))
        return n
      },
      { replace: true },
    )
  }
  const goto = (c: typeof prev) => c && pick(c.chapterId)
  /** 续写下一章：写完最后一章直接往下写，不用回细纲页加一行再翻回来 */
  const createNext = async () => {
    if (!canEdit) {
      toast(`当前身份「${role}」不能新建章节`, 'error')
      return
    }
    void flushAllWrites() // 换到新章前，把这一章没落盘的字先发出去
    try {
      // 章号必须进事务重查：sorted 是内存快照，两个窗口同时点「续写下一章」会拿到同一个
      // index，之后 ?index= 指向、卷章统计、目录顺序全乱，而且没有任何报错。
      const { id, index: newIndex } = await db.transaction('rw', db.chapters, async () => {
        const rows = await db.chapters.where('projectId').equals(projectId).toArray()
        const newIndex = rows.reduce((m, c) => (c.index > m ? c.index : m), 0) + 1
        const id = await db.chapters.add({
          projectId,
          index: newIndex,
          title: '',
          goal: '',
          conflict: '',
          hookType: '',
          pleasureType: '',
          characterIds: [],
          wordTarget: chapterWordsFallback(project?.chapterWords ?? 0),
          content: '',
          status: 'draft',
          storyDay: null,
          createdAt: now(),
          updatedAt: now(),
        } as ChapterRow)
        return { id, index: newIndex }
      })
      setActiveId(Number(id))
      safeSet(lastKey, String(newIndex))
      setParams(
        (prev) => {
          const n = new URLSearchParams(prev)
          n.delete('hit')
          n.set('index', String(newIndex))
          return n
        },
        { replace: true },
      )
    } catch (e) {
      toast(e instanceof Error ? `新建失败：${e.message}` : '新建章节失败', 'error')
    }
  }
  const nextIndex = sorted.length ? sorted[sorted.length - 1].index + 1 : 1
  const total = sorted.reduce((s, c) => s + c.wordCount, 0)

  const hasVols = (volumes ?? []).some((v) => v.fromChapter != null && v.toChapter != null)
  const counts = {
    all: sorted.length,
    empty: sorted.filter((c) => c.wordCount === 0).length,
    draft: sorted.filter((c) => !isDone(c.status) && c.wordCount > 0).length,
    done: sorted.filter((c) => isDone(c.status)).length,
  }
  // 目录筛选与分卷的计算已提前到 hooks 区（useMemo 不能放在 early return 之后）

  /** 目录用 ↑↓ 走：十章的短篇和六十章的长篇，手都不用去够鼠标 */
  const onListKey = (e: GridKey) => {
    // 方向键走的是「眼下这个筛选结果」，不是全书：筛了「未写」就该在未写里走
    const last = navList.length - 1
    const cur = navList.findIndex((c) => c.chapterId === active.chapterId)
    let next = cur
    if (e.key === 'ArrowDown') next = cur < 0 ? 0 : Math.min(last, cur + 1)
    else if (e.key === 'ArrowUp') next = cur < 0 ? 0 : Math.max(0, cur - 1)
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = last
    else if (e.key === 'Enter') {
      // 回车 = 选定这一章，手直接落到正文里
      e.preventDefault()
      document.getElementById('manuscript-body')?.focus()
      return
    } else return
    e.preventDefault()
    if (next < 0 || next > last || next === cur) return
    pick(navList[next].chapterId)
  }

  /* 顶栏是 h-14（56px = 3.5rem）。原来按 3rem 算，每页底部恒定溢出 8px，底栏被裁一条。 */
  return (
    <div className="-mx-[var(--main-pad)] -my-6 flex h-[calc(100vh-3.5rem)]">
      <div className={`${zen ? 'hidden' : 'flex'} w-56 shrink-0 flex-col border-r border-line bg-paper-deep/40`}>
        <div className="flex items-start justify-between gap-2 border-b border-line px-4 py-3">
          <div className="min-w-0">
            <div className="text-small font-medium">章节</div>
            <div className="mt-0.5 text-small text-ink-soft/85">
              {sorted.length} 章 · {total.toLocaleString()} 字
            </div>
          </div>
          {project && <ExportMenu project={project} brief={sorted} />}
        </div>
        <div className="flex flex-wrap items-center gap-1 border-b border-line px-2.5 py-1.5">
          {(
            [
              ['all', '全部', counts.all],
              ['empty', '未写', counts.empty],
              ['draft', '在写', counts.draft],
              ['done', '定稿', counts.done],
            ] as const
          ).map(([k, label, n]) => (
            <button
              key={k}
              onClick={() => setFilter(k)}
              aria-pressed={filter === k}
              className={`rounded-md px-1.5 py-0.5 text-small tabular-nums transition-colors ${
                filter === k ? 'bg-surface text-ink shadow-sm' : 'text-ink-soft/85 hover:text-ink'
              }`}
            >
              {label} {n}
            </button>
          ))}
          {hasVols && <span className="ml-auto pr-0.5 text-small text-ink-soft/85">按卷</span>}
        </div>
        {sorted.length > 30 && (
          <div className="border-b border-line px-2.5 py-1.5">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="搜章号 / 标题（可写「第12章」）"
              className="w-full rounded-md border border-line/70 bg-surface px-2 py-1 text-small text-ink outline-none focus:border-brand"
            />
            {q.trim() && <div className="mt-1 text-small text-ink-soft/85">{navList.length} 章匹配</div>}
          </div>
        )}
        {navList.length > 0 && !navList.some((c) => c.chapterId === active.chapterId) && (
          <button
            onClick={() => {
              setFilter('all')
              setQ('')
            }}
            className="border-b border-line px-2.5 py-1 text-left text-small text-warn-ink-soft transition-colors hover:bg-warn-bg"
          >
            当前第 {active.index} 章被筛掉了 · 显示全部
          </button>
        )}
        {/* 换关键词就重挂一次：虚拟窗口与滚动位置回到结果顶部，不然会停在上一轮的半截 */}
        <ChapterList
          key={q}
          groups={groups}
          hasVols={hasVols}
          activeId={active.chapterId}
          onPick={(id) => pick(id)}
          onKeyDown={onListKey}
        />
        <div className="space-y-1 border-t border-line p-2">
          {/* 写完最后一章直接往下写：不用回细纲页加一行再翻回来 */}
          <Btn
            variant="ghost"
            className="w-full text-small"
            disabled={!canEdit}
            title={canEdit ? undefined : `当前身份「${role}」不能新建章节`}
            onClick={() => void createNext()}
          >
            + 续写第 {nextIndex} 章
          </Btn>
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col bg-surface">
        {/* 正文只等这一章：换章时到货前先给个占位，绝不拿上一章的内容顶上 */}
        {activeRow && activeRow.id === active.chapterId ? (
          <Editor
          key={active.chapterId}
          chapter={activeRow}
          hasPrev={!!prev}
          hasNext={!!next}
          onPrev={() => goto(prev)}
          onNext={() => goto(next)}
          locate={locate && locate.index === active.index ? locate.term : undefined}
          zen={zen}
          onZen={setZen}
          pos={{ at: activeIdx + 1, total: sorted.length }}
          focusAnn={focusAnn}
          role={role}
          canEdit={canEdit}
          />
        ) : (
          <div className="flex flex-1 items-center justify-center text-small text-ink-soft/85">
            正在打开第 {active.index} 章…
          </div>
        )}
      </div>
    </div>
  )
}

/** 历史对照的逐段列表：单版对照与任选两版对照共用同一套配色 */
function DiffLines({ rows }: { rows: DiffRow[] }) {
  return (
    <ul className="mt-2 space-y-1.5">
      {rows.map((r, i) => (
        <li
          key={i}
          className={
            r.op === 'del'
              ? 'rounded bg-danger-bg px-2 py-1 text-small leading-relaxed text-danger-ink-strong'
              : r.op === 'add'
                ? 'rounded bg-success-bg px-2 py-1 text-small leading-relaxed text-success-ink'
                : 'px-2 py-1 text-small leading-relaxed text-ink-soft/70'
          }
        >
          {r.text}
        </li>
      ))}
    </ul>
  )
}

export function ManuscriptPage() {
  return (
    <RequireProject>
      <ManuscriptInner />
    </RequireProject>
  )
}
