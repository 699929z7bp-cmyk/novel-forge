import { useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as GridKey } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'
import { chaptersOf, projectById } from '../db/queries'
import type { AnnotationRow, ChapterRow, SnapshotRow } from '../db/types'
import { RequireProject } from '../components/RequireProject'
import { PageSkeleton, Badge, Btn, EmptyHint, Textarea } from '../components/ui'
import { ExportMenu } from '../components/ExportMenu'
import { useApp } from '../store/app'
import { toast } from '../lib/toast'
import { loadRole } from '../lib/permission'
import { authorLabel, canReview, isOpen } from '../lib/review'
import { aiHealth, aiRevise, REVISE_LABEL, type ReviseMode } from '../lib/ai'
import { countWords } from '../lib/rules'
import { directionBrief, disciplineChecks, type DisciplineResult } from '../lib/directionBrief'
import { flushAllWrites, registerFlusher } from '../lib/flush'
import { useWideLayout } from '../lib/useMediaQuery'
import { clearRescue, readRescue, writeRescue, type Rescue } from '../lib/rescue'
import { listSnapshots, snapshotChapter } from '../lib/snapshots'
import { diffText, summarizeDiff } from '../lib/diff'
import { anchorAlive, relocateAnchor } from '../lib/annotation'
import { registerSaveHandler, type SaveOutcome } from '../lib/save'
import { useSaveStatus } from '../lib/saveStatus'
import { groupByVolume, volumeLabel, chapterWordsFallback, type VolumeGroup } from '../lib/volumes'

interface Conflict {
  /** 库里现在这一版（另一个标签页写的） */
  theirs: string
  at: number
}

/**
 * 编辑器。
 * 多标签页同章是真实场景（作者经常开两三个窗口对照着改），
 * 所以每次落盘前都先看库里那行的 updatedAt 还是不是自己上次写的那一版：
 * 变了 = 别人动过，停下来让人选，绝不静默覆盖。
 */
/** 评审署名：登录名优先；单机没登录时写「本机作者」，不要留空让人猜是谁 */
function reviewerName(): string {
  try {
    return localStorage.getItem('nf:sync-user')?.trim() || '本机作者'
  } catch {
    return '本机作者'
  }
}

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
}: {
  chapter: ChapterRow
  hasPrev: boolean
  hasNext: boolean
  onPrev: () => void
  onNext: () => void
  /** 从校验页跳过来时带着被点名的词，直接选中它 */
  locate?: string
  /** 专注写作：把随查栏和章节列表都收起来，屏幕上只剩这一章 */
  zen?: boolean
  onZen?: (v: boolean) => void
  /** 这是第几章 / 共几章：底栏给一个位置感 */
  pos?: { at: number; total: number }
  /** 评审台点进来要看的批注 id：直接打开批注抽屉并高亮 */
  focusAnn?: number
}) {
  const [text, setText] = useState(chapter.content)
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  // 写库真的抛错时才亮：顶栏要把「没存上」说出来，不能让作者以为存好了
  const [saveFailed, setSaveFailed] = useState(false)
  const markSave = useSaveStatus((s) => s.mark)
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
  /** 窄屏用的底部抽屉：把随查那几块搬下来 */
  const [drawer, setDrawer] = useState(false)
  /** 历史版本：误删整段之后唯一的退路 */
  const [histOpen, setHistOpen] = useState(false)
  /** 批注抽屉与新建批注输入 */
  const [annOpen, setAnnOpen] = useState(false)
  const [annBody, setAnnBody] = useState('')
  const [annConfirmId, setAnnConfirmId] = useState<number | null>(null)
  const [replyFor, setReplyFor] = useState<number | null>(null)
  const [replyBody, setReplyBody] = useState('')
  const [snaps, setSnaps] = useState<SnapshotRow[]>([])
  const [confirmId, setConfirmId] = useState<number | null>(null)
  /** 正在和哪一版历史做对照；null = 只看列表 */
  const [compareId, setCompareId] = useState<number | null>(null)
  /** Ctrl+F 文内查找：浏览器自带的查找框看不见 textarea 里的字 */
  const [findOpen, setFindOpen] = useState(false)
  const [findTerm, setFindTerm] = useState('')
  const [findHit, setFindHit] = useState<{ total: number; nth: number } | null>(null)
  const [fs, setFs] = useState(() => Number(localStorage.getItem('nf:fs') || 15))
  const [lh, setLh] = useState(() => Number(localStorage.getItem('nf:lh') || 1.95))
  const [cw, setCw] = useState(() => Number(localStorage.getItem('nf:cw') || 42))
  const pickType = (k: 'fs' | 'lh' | 'cw', v: number) => {
    localStorage.setItem(`nf:${k}`, String(v))
    if (k === 'fs') setFs(v)
    else if (k === 'lh') setLh(v)
    else setCw(v)
  }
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
  /** 从评审台点「去处理」进来：把对应的批注抽屉打开，不用自己再翻。 */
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
    if (posRef.current) localStorage.setItem(posKey, JSON.stringify(posRef.current))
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
    setSel(end - start >= 8 && picked.trim() ? { start, end, text: picked } : null)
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
      el.scrollIntoView({ block: 'center' })
      return
    }
    el.focus()
    el.setSelectionRange(ann.start, ann.end)
    el.scrollIntoView({ block: 'center' })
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
    if (!sel || revising) return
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
    if (row && row.updatedAt !== baseStamp.current && row.content !== latest.current) {
      setConflict({ theirs: row.content, at: row.updatedAt })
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
    el.focus()
    el.setSelectionRange(at, at + locate.length)
    // 选完还要把它滚到画面中间：浏览器只会保证 caret 露出来，通常贴在底边
    el.scrollTop = Math.max(
      0,
      (el.scrollHeight * at) / Math.max(1, el.value.length) - el.clientHeight / 3,
    )
  }, [locate])

  /* 回到这一章：把上次的光标和滚动位置放回去。
     不 focus —— 刚点完章节下拉就把焦点拽进正文，接着想点「导出」会点不到。 */
  useEffect(() => {
    if (locate) return // 外部带着词来定位时，以那个词为准
    const raw = localStorage.getItem(posKey)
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
    const at = Date.now()
    // 先更新本地基准再写库：liveQuery 的回声可能早于 Promise 完成，
    // 基准落后就会把自己的写当成「别人改的」，自己跟自己冲突。
    latest.current = content
    setText(content)
    undoStack.current = [] // 整章换成了另一版，之前的撤销/重做步骤已经没有落点
    redoStack.current = []
    undoBucket.current = null
    await db.chapters.update(chapter.id!, { content, updatedAt: at, writtenAt: at })
    // 落盘之后才认这一版是「已存」：写失败时基准留在原处，下一次 flush 还会重试
    savedValue.current = content
    baseStamp.current = at
    setSaveFailed(false)
    clearRescue(chapter.id!)
    setRescue(null)
    setSavedAt(at)
  }

  useEffect(() => {
    if (saving) markSave('saving')
    else if (saveFailed) markSave('failed', undefined, '写入失败，改动还在这台电脑上，别关窗口')
    else if (savedAt) markSave('saved', savedAt)
  }, [saving, saveFailed, savedAt, markSave])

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
    if (row.updatedAt !== baseStamp.current && row.content !== latest.current) {
      writeRescue(chapter.id!, latest.current, 'conflict')
      setConflict({ theirs: row.content, at: row.updatedAt })
      return { status: 'conflict', at: row.updatedAt }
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
      await db.chapters.update(chapter.id!, { content: mine, updatedAt: at, writtenAt: at })
    } catch (e) {
      savedValue.current = prevSaved
      baseStamp.current = prevStamp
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

  /** 按钮和 Ctrl+S 走同一条路：结果由这里翻译成人话 */
  const saveNow = async () => {
    const r = await flush({ reason: '手动保存前' })
    if (r.status === 'saved') toast('已保存', 'ok')
    else if (r.status === 'clean') toast(r.snapshotted ? '内容没变，已留一个存档点' : '没有新的改动')
    else if (r.status === 'conflict') toast('另一处已经改过这一章，先处理下面的冲突', 'error')
    else toast(`保存失败：${r.message}`, 'error')
  }

  const openHist = async () => {
    setConfirmId(null)
    setCompareId(null)
    setSnaps(await listSnapshots(chapter.id!))
    setHistOpen(true)
  }

  const restoreSnap = async (s: SnapshotRow) => {
    // 恢复是整章换掉，同样是一次写库：别人在这期间写过这一章就先别动，
    // 否则点「回到 20:14 那一版」会把另一个窗口刚写的几百字直接抹掉。
    const row = await db.chapters.get(chapter.id!)
    if (row && row.updatedAt !== baseStamp.current && row.content !== latest.current) {
      setConflict({ theirs: row.content, at: row.updatedAt })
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

  /** 历史版 vs 当前版的段落对照；latest 是 ref，渲染时取眼前这一版 */
  const compareSnap = compareId == null ? null : snaps.find((s) => s.id === compareId) ?? null
  const compareRows = useMemo(
    () => (compareSnap ? diffText(compareSnap.content, latest.current) : []),
    [compareSnap],
  )
  const compareSummary = summarizeDiff(compareRows)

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
  /** dir 1 往后、-1 往前、0 从头。命中位置按字符偏移算，和正文滚动的比例一致 */
  const findStep = (term: string, dir: 1 | -1 | 0) => {
    const el = document.getElementById('manuscript-body') as HTMLTextAreaElement | null
    if (!el || !term) {
      setFindHit(null)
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
    el.focus()
    el.setSelectionRange(hits[idx], hits[idx] + term.length)
    el.scrollTop = Math.max(
      0,
      (el.scrollHeight * hits[idx]) / Math.max(1, el.value.length) - el.clientHeight / 3,
    )
    setFindHit({ total: hits.length, nth: idx + 1 })
  }

  useEffect(() => {
    if (!zen) return
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onZen?.(false)
    }
    window.addEventListener('keydown', onEsc)
    return () => window.removeEventListener('keydown', onEsc)
  }, [zen, onZen])

  /** Ctrl/⌘+F 开文内查找；Esc 先关抽屉和查找条，再交给专注模式那个监听 */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey
      if (mod && (e.key === 'f' || e.key === 'F')) {
        e.preventDefault()
        setFindOpen(true)
        requestAnimationFrame(() => document.getElementById('nf-find')?.focus())
      } else if (e.key === 'Escape') {
        if (findOpen) {
          setFindOpen(false)
          setFindTerm('')
          setFindHit(null)
        }
        if (drawer) setDrawer(false)
        if (histOpen) setHistOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [findOpen, drawer, histOpen])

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
      // 关页/崩溃时 IndexedDB 的写来得及的概率很低，所以先同步把这一版塞进 localStorage。
      // 原来这步只写在「别人也改过」的分支里，正常关标签反而什么都没有——实测就是库没进、救生圈为空。
      writeRescue(chapter.id!, mine, 'unload')
      void (async () => {
        const row = await db.chapters.get(chapter.id!)
        if (!row) return
        if (row.updatedAt === baseStamp.current) {
          try {
            await db.chapters.update(chapter.id!, { content: mine, updatedAt: Date.now() })
            clearRescue(chapter.id!) // 真进了库才撤掉兜底副本
          } catch {
            // 写失败就留着这份，下次打开会提示「上次没存上」
          }
        } else if (row.content !== mine) {
          // 别人也改过：不覆盖，把本地版本标成冲突，交给人选
          writeRescue(chapter.id!, mine, 'conflict')
        }
      })()
    }
  }, [chapter.id])

  const onChange = (v: string, isComposing = false) => {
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

  /** Ctrl/Cmd+Z：从自己的栈里退一步；Shift+Z 仍交给浏览器 */
  const onUndo = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 'z') return
    const snap = undoStack.current.pop()
    if (!snap) return
    e.preventDefault()
    undoBucket.current = null // 撤销之后是新的节拍，别让下一段输入并进这一条
    // 撤销也是一次写库。别人在这期间改过这一章时，退回去就是把对方的字盖掉，
    // 所以先按 flush 的同一套规则比一次 updatedAt：冲突就交给红条，正文一个字不动。
    void (async () => {
      const row = await db.chapters.get(chapter.id!)
      if (row && row.updatedAt !== baseStamp.current && row.content !== savedValue.current) {
        undoStack.current.push(snap) // 没退成，把这一步放回栈顶
        setConflict({ theirs: row.content, at: row.updatedAt })
        return
      }
      // 撤掉的这一步要能重做：把眼前的文本压进重做栈
      redoStack.current.push({ text: latest.current, caret: bodyEl()?.selectionStart ?? 0 })
      if (redoStack.current.length > UNDO_LIMIT) redoStack.current.shift()
      latest.current = snap.text
      setText(snap.text)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(flush, 20)
      bodyEl()?.setSelectionRange(snap.caret, snap.caret)
    })()
  }

  /** Ctrl/Cmd+Shift+Z 或 Ctrl/Cmd+Y：重做一步；和撤销一样，写库前先比一次基准 */
  const onRedo = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const k = e.key.toLowerCase()
    const hit = (e.ctrlKey || e.metaKey) && !e.altKey && (k === 'y' || (k === 'z' && e.shiftKey))
    if (!hit) return
    const snap = redoStack.current.pop()
    if (!snap) return
    e.preventDefault()
    undoBucket.current = null
    void (async () => {
      const row = await db.chapters.get(chapter.id!)
      if (row && row.updatedAt !== baseStamp.current && row.content !== savedValue.current) {
        redoStack.current.push(snap)
        setConflict({ theirs: row.content, at: row.updatedAt })
        return
      }
      undoStack.current.push({ text: latest.current, caret: bodyEl()?.selectionStart ?? 0 })
      if (undoStack.current.length > UNDO_LIMIT) undoStack.current.shift()
      latest.current = snap.text
      setText(snap.text)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(flush, 20)
      bodyEl()?.setSelectionRange(snap.caret, snap.caret)
    })()
  }

  const words = useMemo(() => countWords(text), [text])
  /** 「这次坐下来写了多少」：进这一章时的字数为基线，切章由 key 重置。不算到全书，也不落库 */
  const [baseline] = useState(() => countWords(chapter.content))
  const sessionDelta = words - baseline
  const pct = chapter.wordTarget ? Math.min(100, (words / chapter.wordTarget) * 100) : 0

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
  const terms = useLiveQuery(
    () => db.terms.where('projectId').equals(chapter.projectId).toArray(),
    [chapter.projectId],
  )
  const [asideOn, setAsideOn] = useState(() => localStorage.getItem('nf:aside') !== '0')
  /* 随查不需要跟着每个键走：每敲一个字就把人物、词条、数值各扫一遍全文，
     9000 字 × N 个实体是这一页最贵的一步。用一份 300ms 防抖后的正文去匹配，
     打字时右栏慢半拍，编辑器不受影响。 */
  const [scanText, setScanText] = useState(text)
  useEffect(() => {
    if (scanText === text) return
    const t = window.setTimeout(() => setScanText(text), 300)
    return () => window.clearTimeout(t)
  }, [text, scanText])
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

  /** 随查的内容本体：宽屏挂在右栏，窄屏从底部抽上来，两处共用同一份 */
  const asideCards = (
    <>

      {/* 写到第三章就忘了这一章要干什么：细纲就摆在正文旁边，不用切页 */}
      {(chapter.goal || chapter.conflict || chapter.hookType || chapter.pleasureType) && (
        <section className="mx-2.5 mt-2.5 rounded-xl border border-line/60 bg-surface/45 px-3 py-2.5">
          <div className="mb-1.5 flex items-baseline justify-between">
            <span className="text-xs text-ink-soft/85">本章细纲</span>
            <Link to="/chapters" className="text-xs text-brand hover:underline">
              细纲
            </Link>
          </div>
          <ul className="space-y-1.5 text-xs leading-[1.65]">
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
              <li className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-ink-soft/85">
                {chapter.hookType && <span>钩子 · {chapter.hookType}</span>}
                {chapter.pleasureType && <span>爽点 · {chapter.pleasureType}</span>}
              </li>
            )}
          </ul>
        </section>
      )}

      {dir && (dir.discipline ?? []).some((x) => x.trim()) && (
        <section className="mx-2.5 mt-2.5 rounded-xl border border-line/60 bg-surface/45 px-3 py-2.5">
          <div className="mb-1.5 flex items-baseline justify-between">
            <span className="text-xs text-ink-soft/85">写作纪律</span>
            <Link to="/direction" className="text-xs text-brand hover:underline">
              方向
            </Link>
          </div>
          <ul className="space-y-1.5 text-xs leading-[1.65]">
            {ruleResults
              ? ruleResults.map((r) => (
                  <li key={r.rule} className="flex items-start gap-1.5">
                    <span
                      className={`mt-[1px] shrink-0 ${
                        r.status === 'hit' ? 'text-warn-ink-soft' : r.status === 'ok' ? 'text-emerald-600' : 'text-ink-soft/85'
                      }`}
                      aria-hidden
                    >
                      {r.status === 'hit' ? '!' : r.status === 'ok' ? '✓' : '·'}
                    </span>
                    <span className="min-w-0">
                      <span className="text-ink/85">{r.rule}</span>
                      <span className="ml-1 text-ink-soft/85">{r.text}</span>
                      {r.evidence && <span className="block text-[11px] text-ink-soft/85">{r.evidence}</span>}
                    </span>
                  </li>
                ))
              : (dir.discipline ?? [])
                  .filter((x) => x.trim())
                  .map((rule) => (
                    <li key={rule} className="flex gap-1.5">
                      <span className="shrink-0 text-ink-soft/85">·</span>
                      <span className="min-w-0 text-ink/85">{rule}</span>
                    </li>
                  ))}
          </ul>
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
            <Btn className="px-2 py-0.5 text-xs" onClick={runDiscipline}>
              {ruleResults ? '再查一次' : '检查本章'}
            </Btn>
            <span className="text-[11px] text-ink-soft/85">只查说明文长度、连续被动、章末套话；其余自己对照</span>
          </div>
        </section>
      )}

      <section className="mx-2.5 mt-2.5 rounded-xl border border-line/60 bg-surface/45 px-3 py-2.5">
        <div className="mb-1.5 flex items-baseline justify-between">
          <span className="flex items-baseline gap-1.5"><span className="text-xs text-ink-soft/85">本章伏笔</span><span className="text-xs tabular-nums text-ink-soft/85">{chapterFores.length}</span></span>
          <Link to="/foreshadows" className="text-xs text-brand hover:underline">
            全部
          </Link>
        </div>
        {chapterFores.length === 0 ? (
          <p className="text-xs leading-[1.65] text-ink-soft/85">这一章没安排埋或收。</p>
        ) : (
          <ul className="space-y-2">
            {chapterFores.slice(0, 5).map((f) => {
              const plant = f.plantChapter === chapter.index
              return (
                <li key={f.id} className="flex items-start gap-1.5">
                  <span
                    className={`mt-[2px] shrink-0 rounded px-1 text-xs leading-4 ${
                      plant ? 'bg-brand/12 text-brand' : 'bg-warn-bg-strong text-warn-ink-soft'
                    }`}
                  >
                    {plant ? '埋' : '收'}
                  </span>
                  <span className="min-w-0 flex-1 text-xs leading-[1.65] text-ink/85">
                    {f.content || '未命名伏笔'}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="mx-2.5 mt-2.5 rounded-xl border border-line/60 bg-surface/45 px-3 py-2.5">
        <div className="mb-1.5 flex items-baseline justify-between">
          <span className="flex items-baseline gap-1.5"><span className="text-xs text-ink-soft/85">写到的人</span><span className="text-xs tabular-nums text-ink-soft/85">{hitPeople.length}</span></span>
          <Link to="/characters" className="text-xs text-brand hover:underline">
            谱系
          </Link>
        </div>
        {hitPeople.length === 0 ? (
          <p className="text-xs leading-[1.65] text-ink-soft/85">还没出现已登记的人名。</p>
        ) : (
          <ul className="space-y-2">
            {hitPeople.slice(0, 6).map((p) => (
              <li key={p.id} className="text-xs leading-[1.65]">
                <span className="font-medium text-ink">{p.name}</span>
                {p.role && <span className="ml-1 text-ink-soft/85">{p.role}</span>}
                {(p.want || p.obstacle) && (
                  <div className="text-xs text-ink-soft/85">
                    {p.want}
                    {p.want && p.obstacle ? ' · ' : ''}
                    {p.obstacle}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mx-2.5 mt-2.5 rounded-xl border border-line/60 bg-surface/45 px-3 py-2.5">
        <div className="mb-1.5 flex items-baseline justify-between">
          <span className="flex items-baseline gap-1.5"><span className="text-xs text-ink-soft/85">用到的词</span><span className="text-xs tabular-nums text-ink-soft/85">{hitTerms.length}</span></span>
          <Link to="/setting?tab=名词表" className="text-xs text-brand hover:underline">
            名词表
          </Link>
        </div>
        {hitTerms.length === 0 ? (
          <p className="text-xs leading-[1.65] text-ink-soft/85">正文里还没有登记过的名词。</p>
        ) : (
          <ul className="space-y-2">
            {hitTerms.slice(0, 6).map((t) => (
              <li key={t.id} className="text-xs leading-[1.65]">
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
                  <div className="line-clamp-2 text-xs text-ink-soft/85">{t.definition}</div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {(facts ?? []).length > 0 && (
        <section className="mx-2.5 mt-2.5 rounded-xl border border-line/60 bg-surface/45 px-3 py-2.5">
          <div className="mb-1.5 flex items-baseline justify-between">
            <span className="flex items-baseline gap-1.5">
              <span className="text-xs text-ink-soft/85">写到的数值</span>
              <span className="text-xs tabular-nums text-ink-soft/85">{hitFacts.length}</span>
            </span>
            <Link to="/setting?tab=数值表" className="text-xs text-brand hover:underline">
              登记表
            </Link>
          </div>
          {hitFacts.length === 0 ? (
            <p className="text-xs leading-[1.65] text-ink-soft/85">正文里还没出现登记过的数值名词。</p>
          ) : (
            <ul className="space-y-1.5">
              {hitFacts.slice(0, 6).map((f) => (
                <li key={f.id} className="flex items-baseline gap-1.5 text-xs leading-[1.65]">
                  <span className="min-w-0 flex-1 truncate text-ink/85">{f.name}</span>
                  <span className="shrink-0 tabular-nums font-medium text-ink">
                    {f.value}
                    {f.unit && <span className="ml-0.5 text-xs text-ink-soft/85">{f.unit}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {liveRules.length > 0 && (
        <section className="mx-2.5 mt-2.5 rounded-xl border border-line/60 bg-surface/45 px-3 py-2.5">
          <div className="mb-1.5 flex items-baseline justify-between">
            <span className="flex items-baseline gap-1.5">
              <span className="text-xs text-ink-soft/85">能力约束</span>
              <span className="text-xs tabular-nums text-ink-soft/85">{liveRules.length}</span>
            </span>
            <Link to="/setting?tab=约束词典" className="text-xs text-brand hover:underline">
              设置
            </Link>
          </div>
          <ul className="space-y-1.5">
            {liveRules.slice(0, 4).map((r) => (
              <li key={r.id} className="text-xs leading-[1.6] text-ink-soft/85">
                <span className="text-ink/85">{r.label || '未命名规则'}</span>
                <span className="text-ink-soft/85">
                  {r.abilityKeyword ? `：写「${r.abilityKeyword}」时不能同时出现「${r.forbidKeyword || '…'}」` : ''}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="mx-2.5 mt-2.5 mb-3 rounded-xl border border-line/50 px-3 py-2.5">
        <div className="mb-1.5 text-xs text-ink-soft/85">快捷键</div>
        <ul className="space-y-1 text-xs text-ink-soft/85">
          <li className="flex items-baseline justify-between gap-2">
            <span>上一章 / 下一章</span>
            <span className="shrink-0 tabular-nums text-ink-soft/85">Alt ← →</span>
          </li>
          <li className="flex items-baseline justify-between gap-2">
            <span>立即保存</span>
            <span className="shrink-0 tabular-nums text-ink-soft/85">Ctrl S</span>
          </li>
          <li className="flex items-baseline justify-between gap-2">
            <span>全局搜索</span>
            <span className="shrink-0 tabular-nums text-ink-soft/85">Ctrl K</span>
          </li>
        </ul>
      </div>
    </>
  )

  const aside = (
    <aside
      aria-label="随查"
      className="hidden w-[17rem] shrink-0 flex-col overflow-y-auto border-l border-line bg-paper-deep/25 thin-scroll xl:flex">
      <div className="flex items-baseline justify-between border-b border-line px-3.5 py-3">
        <span className="text-xs font-medium">随查</span>
        <span className="text-xs text-ink-soft/85">跟着正文变</span>
      </div>
      {asideCards}
    </aside>
  )

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
      {conflict && (
        <div className="border-b border-danger-line bg-danger-bg px-5 py-2.5 text-xs text-danger-ink-strong">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              这一章在另一个标签页被改过（
              {new Date(conflict.at).toLocaleTimeString('zh-CN', { hour12: false })}），自动保存已暂停。
              <span className="ml-1 text-danger-ink/70">
                对方 {countWords(conflict.theirs).toLocaleString()} 字 · 我的 {words.toLocaleString()} 字
              </span>
            </div>
            <div className="flex shrink-0 gap-2">
              <Btn
                size="sm"
                variant="danger"
                onClick={() => {
                  void forceSave(latest.current).then(() => setConflict(null))
                }}
              >
                保留我的，覆盖对方
              </Btn>
              <Btn
                size="sm"
                onClick={() => {
                  void forceSave(conflict.theirs).then(() => setConflict(null))
                }}
              >
                用对方的覆盖我
              </Btn>
            </div>
          </div>
        </div>
      )}

      {rescue && rescue.content !== text && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-warn-line bg-warn-bg px-5 py-2 text-xs text-warn-ink">
          <span>
            上次离开这一章时有 {countWords(rescue.content).toLocaleString()} 字没存上（另一处也改过），留了一份本地版本。
          </span>
          <span className="flex shrink-0 gap-2">
            <button
              onClick={() => {
                void forceSave(rescue.content).then(() => setConflict(null))
              }}
              className="rounded-lg border border-warn-line-strong bg-surface px-2 py-1 font-medium text-warn-ink-soft hover:bg-warn-bg-strong"
            >
              用这份
            </button>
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

      {/* 章节标题是可编辑 input，没法直接当 h1；给读屏留一个真正的页面标题 */}
      <h1 className="sr-only">{`第 ${chapter.index} 章 ${chapter.title || '未命名'}`}</h1>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 text-xs text-ink-soft/85">第 {chapter.index} 章</span>
          <input
            className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1 py-0.5 text-sm font-semibold outline-none hover:border-line focus:border-brand focus:bg-surface"
            defaultValue={chapter.title}
            placeholder="章节标题"
            onBlur={(e) => e.target.value !== chapter.title && db.chapters.update(chapter.id!, { title: e.target.value })}
          />
        </div>
        <div className="flex items-center gap-2">
          <Link
            to="/foreshadows"
            title={
              plantHere || collectHere
                ? `本章要埋 ${plantHere} 条、要收 ${collectHere} 条`
                : `全书还有 ${openAll} 条没回收`
            }
            className={`hidden shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-xs tabular-nums transition-[color,border-color,background-color] sm:flex ${
              plantHere || collectHere
                ? 'border-brand/35 bg-brand/5 text-brand'
                : 'border-line/70 text-ink-soft/85 hover:border-brand/35 hover:text-brand'
            }`}
          >
            <span aria-hidden>✦</span>
            {plantHere || collectHere ? `埋 ${plantHere} · 收 ${collectHere}` : `未回收 ${openAll}`}
          </Link>
          <button onClick={() => db.chapters.update(chapter.id!, { status: chapter.status === 'done' ? 'draft' : 'done' })}>
            {chapter.status === 'done' ? <Badge tone="brand">定稿</Badge> : <Badge>草稿</Badge>}
          </button>
          <Btn size="sm" onClick={() => void saveNow()}>
            立即保存
          </Btn>
          <button
            onClick={() => setDrawer(true)}
            title="随查：本章细纲、伏笔、人物、名词"
            className="shrink-0 rounded-lg border border-line/70 px-1.5 py-1 text-xs text-ink-soft/85 transition-colors hover:border-brand/35 hover:text-brand xl:hidden"
          >
            随查
          </button>
          <button
            onClick={() => setTypeOpen((v) => !v)}
            title="排版：字号、行距、栏宽"
            aria-expanded={typeOpen}
            className={`shrink-0 rounded-lg border px-1.5 py-1 text-xs transition-colors ${
              typeOpen
                ? 'border-brand/40 bg-brand/5 text-brand'
                : 'border-line/70 text-ink-soft/85 hover:border-brand/35 hover:text-brand'
            }`}
          >
            Aa
          </button>
          <button
            onClick={() => onZen?.(!zen)}
            title={zen ? '退出专注（Esc）' : '专注：只留正文'}
            aria-pressed={!!zen}
            className={`shrink-0 rounded-lg border px-1.5 py-1 text-xs transition-colors ${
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
                setAsideOn(!asideOn)
                localStorage.setItem('nf:aside', asideOn ? '0' : '1')
              }}
              title={asideOn ? '收起右侧随查' : '打开右侧随查'}
              className="hidden shrink-0 rounded-lg border border-line/70 px-1.5 py-1 text-xs text-ink-soft/85 transition-colors hover:border-brand/35 hover:text-brand xl:block"
            >
              {asideOn ? '随查 ›' : '‹ 随查'}
            </button>
          )}
        </div>
      </div>

      {findOpen && (
        <div className="flex items-center gap-2 border-b border-line bg-surface px-3 py-1.5 sm:px-5">
          <input
            id="nf-find"
            value={findTerm}
            placeholder="在正文里找…"
            onChange={(e) => {
              setFindTerm(e.target.value)
              findStep(e.target.value, 0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                findStep(findTerm, e.shiftKey ? -1 : 1)
              }
            }}
            className="min-w-0 flex-1 rounded-md border border-line bg-paper/60 px-2 py-1 text-[13px] text-ink outline-none focus:border-brand"
          />
          <span className="shrink-0 text-xs tabular-nums text-ink-soft/85">
            {findTerm ? (findHit?.total ? `${findHit.nth}/${findHit.total}` : '没有') : ''}
          </span>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              onClick={() => findStep(findTerm, -1)}
              title="上一处（Shift+Enter）"
              className="tap rounded-md px-1.5 py-1 text-xs text-ink-soft hover:bg-paper-deep hover:text-ink"
            >
              ‹
            </button>
            <button
              onClick={() => findStep(findTerm, 1)}
              title="下一处（Enter）"
              className="tap rounded-md px-1.5 py-1 text-xs text-ink-soft hover:bg-paper-deep hover:text-ink"
            >
              ›
            </button>
            <button
              onClick={() => {
                setFindOpen(false)
                setFindTerm('')
                setFindHit(null)
              }}
              title="关闭（Esc）"
              className="tap rounded-md px-1.5 py-1 text-xs text-ink-soft hover:bg-paper-deep hover:text-ink"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {typeOpen && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-line bg-paper/60 px-5 py-2 text-xs text-ink-soft">
          <TypeGroup label="字号" value={fs} opts={[14, 15, 16, 17, 18]} unit="px" onPick={(v) => pickType('fs', v)} />
          <TypeGroup label="行距" value={lh} opts={[1.7, 1.95, 2.2]} onPick={(v) => pickType('lh', v)} />
          <TypeGroup label="栏宽" value={cw} opts={[34, 42, 50]} unit="字" onPick={(v) => pickType('cw', v)} />
        </div>
      )}

      {locateTerm && (
        <div className="flex items-center justify-between gap-2 border-b border-warn-line bg-warn-bg px-5 py-1.5 text-xs text-warn-ink">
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

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5 thin-scroll">
        {/* AI 改写：只处理你选中的那一段，替换要你点，点完还能撤一步 */}
        {(aiReady && (sel || revised)) || revErr ? (
          <div className="mx-auto mb-3 w-full space-y-2" style={{ maxWidth: `${zen ? Math.max(cw, 50) : cw}rem` }}>
            {revErr && (
              <div className="rounded-xl border border-warn-line-strong bg-warn-bg px-3 py-2 text-xs text-warn-ink-soft">{revErr}</div>
            )}

            {aiReady && sel && !revised && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-line bg-surface/95 px-3 py-2 text-xs text-ink-soft shadow-sm">
                <span className="text-ink">选中 {sel.text.trim().length} 字</span>
                <span>AI 只改写法，情节不动</span>
                <span className="ml-auto flex items-center gap-1.5">
                  {(['polish', 'dedupe', 'deai'] as ReviseMode[]).map((m) => (
                    <button
                      key={m}
                      onClick={() => doRevise(m)}
                      disabled={!!revising}
                      className="tap rounded-md border border-line px-2 py-1 text-xs text-ink transition-colors hover:border-brand/40 hover:text-brand disabled:opacity-40"
                    >
                      {revising === m ? '改写中…' : REVISE_LABEL[m]}
                    </button>
                  ))}
                </span>
              </div>
            )}

            {revised && (
              <div className="space-y-2 rounded-xl border border-brand/30 bg-brand/5 px-3 py-2.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-ink-soft">
                  <span className="font-semibold text-ink">{REVISE_LABEL[revised.mode]}结果</span>
                  <span>
                    改前 {revised.before.trim().length} 字 → 改后 {revised.after.trim().length} 字
                  </span>
                  <span className="ml-auto flex items-center gap-1.5">
                    {revised.cands.length > 1 && (
                      <button
                        onClick={nextCand}
                        className="tap rounded-md border border-line px-2 py-1 text-xs text-ink transition-colors hover:border-brand/40 hover:text-brand"
                      >
                        换一条
                      </button>
                    )}
                    <button
                      onClick={applyRevise}
                      className="tap rounded-md bg-brand px-2.5 py-1 text-xs text-white transition-opacity hover:opacity-90"
                    >
                      替换这一段
                    </button>
                    <button
                      onClick={() => setRevised(null)}
                      className="tap rounded-md px-2 py-1 text-xs text-ink-soft hover:text-ink"
                    >
                      丢弃
                    </button>
                  </span>
                </div>
                <p className="whitespace-pre-wrap text-body leading-relaxed text-ink">{revised.after}</p>
                <p className="text-xs text-ink-soft/85">
                  核对一遍再替换：人物、情节、先后顺序都不该变，只该变写法。
                </p>
              </div>
            )}


          </div>
        ) : null}

        <textarea
          id="manuscript-body"
          value={text}
          onChange={(e) => onChange(e.target.value, (e.nativeEvent as InputEvent).isComposing)}
          onKeyDown={(e) => {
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
          onScroll={touchPos}
          placeholder="正文。这一页只管写，校验和统计在别处。"
          /* 一行别拉太长：中文正文超过 40 来字眼睛就回行困难，这里限宽并居中 */
          className="paper-textarea mx-auto block min-h-[420px] w-full resize-none border-0 bg-transparent text-ink outline-none placeholder:text-ink-soft/85"
          style={{ fontSize: `${fs}px`, lineHeight: lh, maxWidth: `${zen ? Math.max(cw, 50) : cw}rem` }}
          spellCheck={false}
        />
      </div>

      {/* 底栏分三组，别把五段数字排成一条：翻章 / 进度（百分比跟着条走）/ 字数（数字比单位重） / 保存状态 */}
      <div className="flex items-center gap-2 border-t border-line bg-surface px-3 py-2.5 sm:gap-3 sm:px-5">
        <div className="flex shrink-0 items-center gap-1">
          <Btn
            size="sm"
            icon
            aria-label="上一章"
            title="上一章"
            disabled={!hasPrev}
            onClick={onPrev}
            className="text-[13px] leading-none disabled:opacity-25"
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
            className="text-[13px] leading-none disabled:opacity-25"
          >
            ›
          </Btn>
        </div>

        {pos && (
          <span
            className="hidden shrink-0 text-xs tabular-nums text-ink-soft/85 sm:inline"
            title={`第 ${pos.at} 章 / 共 ${pos.total} 章`}
          >
            {pos.at}/{pos.total}
          </span>
        )}

        <div className="flex min-w-0 flex-1 items-center gap-2">
          <div className="h-1.5 min-w-6 flex-1 overflow-hidden rounded-full bg-line">
            <div
              className={`h-full min-w-[2px] rounded-full ${pct > 100 ? 'bg-danger-dot' : 'bg-brand'}`}
              style={{ width: `${Math.min(100, pct)}%` }}
            />
          </div>
          <span
            className={`w-8 shrink-0 text-right text-xs tabular-nums ${pct > 100 ? 'text-danger-ink' : 'text-ink-soft/85'}`}
          >
            {chapter.wordTarget ? `${Math.round(pct)}%` : ''}
          </span>
        </div>

        <div className="shrink-0 whitespace-nowrap text-xs tabular-nums text-ink-soft/85">
          <span data-testid="manuscript-words" className="text-body font-medium text-ink">{words.toLocaleString()}</span>
          <span className="mx-0.5 text-ink-soft/85">/</span>
          {chapter.wordTarget ? chapter.wordTarget.toLocaleString() : '未设目标'}
          <span className="ml-0.5">字</span>
          {sessionDelta > 0 && (
            <span className="ml-2 hidden text-brand sm:inline">本轮 +{sessionDelta.toLocaleString()}</span>
          )}
        </div>

        <button
          onClick={() => void openHist()}
          title="看这一章的历史版本"
          className="shrink-0 whitespace-nowrap text-right text-xs tabular-nums text-ink-soft/85 transition-colors hover:text-brand"
        >
          <span className="hidden sm:inline">
            {saving ? '保存中…' : savedAt ? `已存 ${new Date(savedAt).toLocaleTimeString('zh-CN', { hour12: false })}` : '未改动'}
            <span className="ml-1 text-ink-soft/85">· 历史</span>
          </span>
          <span className="sm:hidden">历史</span>
        </button>
        <button
          onClick={() => setAnnOpen(true)}
          title="本章批注"
          className="shrink-0 whitespace-nowrap text-right text-xs tabular-nums text-ink-soft/85 transition-colors hover:text-brand"
        >
          批注{(annotations && annotations.length > 0) ? ` ${annotations.length}` : ''}
        </button>
      </div>
      </div>
      {asideOn && !zen && aside}

      {drawer && (
        <div className="fixed inset-0 z-40 flex items-end bg-ink/25 xl:hidden" onClick={() => setDrawer(false)}>
          <div
            role="dialog"
            aria-label="随查"
            className="max-h-[72vh] w-full overflow-y-auto rounded-t-2xl border-t border-line bg-surface pb-3 shadow-2xl thin-scroll"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-surface px-4 py-2.5">
              <span className="text-body font-medium">随查</span>
              <button
                onClick={() => setDrawer(false)}
                className="tap rounded-md px-2 py-1 text-xs text-ink-soft hover:bg-paper-deep hover:text-ink"
              >
                收起
              </button>
            </div>
            {asideCards}
          </div>
        </div>
      )}

      {histOpen && (
        <div className="fixed inset-0 z-40 flex items-end bg-ink/25" onClick={() => setHistOpen(false)}>
          <div
            role="dialog"
            aria-label="历史版本"
            className="max-h-[72vh] w-full overflow-y-auto rounded-t-2xl border-t border-line bg-surface pb-3 shadow-2xl thin-scroll sm:mx-auto sm:mb-8 sm:max-w-md sm:rounded-2xl sm:border"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-surface px-4 py-2.5">
              <span className="text-body font-medium">第 {chapter.index} 章 · 历史版本</span>
              <button
                onClick={() => setHistOpen(false)}
                className="tap rounded-md px-2 py-1 text-xs text-ink-soft hover:bg-paper-deep hover:text-ink"
              >
                收起
              </button>
            </div>
            {compareSnap && (
              <div className="border-b border-line/60 px-4 py-3">
                <div className="flex items-baseline justify-between text-xs text-ink-soft/85">
                  <span>对照：历史版 → 当前版</span>
                  <span>新增 {compareSummary.added} 段 · 删掉 {compareSummary.removed} 段</span>
                </div>
                <ul className="mt-2 space-y-1.5">
                  {compareRows.map((r, i) => (
                    <li
                      key={i}
                      className={
                        r.op === 'del'
                          ? 'rounded bg-danger-bg px-2 py-1 text-xs leading-relaxed text-danger-ink-strong'
                          : r.op === 'add'
                            ? 'rounded bg-emerald-50 px-2 py-1 text-xs leading-relaxed text-emerald-900'
                            : 'px-2 py-1 text-xs leading-relaxed text-ink-soft/70'
                      }
                    >
                      {r.text}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {snaps.length === 0 ? (
              <p className="px-4 py-7 text-center text-xs leading-relaxed text-ink-soft/85">
                还没有留过版本。
                <br />
                手动保存、或者一次删掉一大段时，这里会多一版。
              </p>
            ) : (
              <ul className="divide-y divide-line/60">
                {snaps.map((s) => (
                  <li key={s.id} className="px-4 py-2.5">
                    <div className="flex items-baseline gap-2 text-xs">
                      <span className="shrink-0 tabular-nums text-ink">
                        {new Date(s.at).toLocaleString('zh-CN', {
                          month: '2-digit',
                          day: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: false,
                        })}
                      </span>
                      <span className="min-w-0 truncate text-xs text-ink-soft/85">{s.reason}</span>
                      <span className="ml-auto shrink-0 tabular-nums text-xs text-ink-soft/85">
                        {s.words.toLocaleString()} 字
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-soft/85">
                      {s.content.trim().slice(0, 90) || '（空）'}
                    </p>
                    <div className="mt-1.5 flex items-center justify-end gap-2">
                      <button
                        onClick={() => setCompareId(compareId === s.id ? null : s.id!)}
                        className="rounded-md border border-line/70 px-2 py-0.5 text-xs text-ink-soft transition-colors hover:border-brand/40 hover:text-brand"
                      >
                        {compareId === s.id ? '退出对照' : '对照'}
                      </button>
                      {confirmId === s.id && (
                        <span className="text-xs text-danger-ink/80">当前这版会先存下</span>
                      )}
                      <button
                        onClick={() => (confirmId === s.id ? void restoreSnap(s) : setConfirmId(s.id!))}
                        className={`rounded-md px-2 py-0.5 text-xs transition-colors ${
                          confirmId === s.id
                            ? 'bg-danger-solid text-white'
                            : 'border border-line/70 text-ink-soft hover:border-brand/40 hover:text-brand'
                        }`}
                      >
                        {confirmId === s.id ? '确认恢复' : '恢复这一版'}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {annOpen && (
        <div className="fixed inset-0 z-40 flex items-end bg-ink/25" onClick={() => setAnnOpen(false)}>
          <div
            role="dialog"
            aria-label="本章批注"
            className="max-h-[72vh] w-full overflow-y-auto rounded-t-2xl border-t border-line bg-surface pb-3 shadow-2xl thin-scroll sm:mx-auto sm:mb-8 sm:max-w-md sm:rounded-2xl sm:border"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-surface px-4 py-2.5">
              <span className="text-body font-medium">第 {chapter.index} 章 · 批注</span>
              <button
                onClick={() => setAnnOpen(false)}
                className="tap rounded-md px-2 py-1 text-xs text-ink-soft hover:bg-paper-deep hover:text-ink"
              >
                收起
              </button>
            </div>

            <div className="border-b border-line/60 px-4 py-3">
              <div className="mb-1.5 text-xs text-ink-soft/85">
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

            {!annotations || annotations.length === 0 ? (
              <p className="px-4 py-7 text-center text-xs leading-relaxed text-ink-soft/85">
                还没有批注。圈一段正文，写一句提醒，存在本章里。
              </p>
            ) : (
              <ul className="divide-y divide-line/60">
                {annotations.map((a) => {
                  const alive = anchorAlive(latest.current, a)
                  const open = isOpen(a)
                  return (
                    <li
                      key={a.id}
                      id={`ann-${a.id}`}
                      className={`px-4 py-2.5 ${focusAnn === a.id ? 'bg-brand/[0.06] ring-1 ring-inset ring-brand/25' : ''}`}
                    >
                      <div className="flex flex-wrap items-baseline gap-2 text-xs">
                        <Badge tone={alive ? 'brand' : 'warn'}>{alive ? '锚点在位' : '已漂移'}</Badge>
                        <Badge tone={open ? 'warn' : 'muted'}>{open ? '待处理' : '已处理'}</Badge>
                        <span className="min-w-0 flex-1 truncate text-xs text-ink-soft/85">{authorLabel(a)}</span>
                      </div>
                      <p className="mt-1 truncate text-xs text-ink-soft/85">「{a.anchor.slice(0, 24)}」</p>
                      <p className="mt-1 text-xs leading-relaxed text-ink">{a.body}</p>
                      {a.reply && (
                        <div className="mt-1.5 rounded-lg border border-line/70 bg-paper/60 px-2.5 py-2 text-xs leading-relaxed text-ink-soft">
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
                              className="rounded-md border border-line/70 px-2 py-0.5 text-xs text-ink-soft"
                            >
                              取消
                            </button>
                            <button
                              onClick={() => void saveReply(a)}
                              className="rounded-md bg-brand px-2 py-0.5 text-xs text-paper"
                            >
                              记下回复
                            </button>
                          </div>
                        </div>
                      )}
                      <div className="mt-1.5 flex flex-wrap items-center justify-end gap-2">
                        <button
                          onClick={() => jumpToAnn(a)}
                          className="rounded-md border border-line/70 px-2 py-0.5 text-xs text-ink-soft hover:border-brand/40 hover:text-brand"
                        >
                          定位
                        </button>
                        <button
                          onClick={() => {
                            setReplyFor(replyFor === a.id ? null : a.id!)
                            setReplyBody(a.reply ?? '')
                          }}
                          className="rounded-md border border-line/70 px-2 py-0.5 text-xs text-ink-soft hover:border-brand/40 hover:text-brand"
                        >
                          {a.reply ? '改回复' : '回复'}
                        </button>
                        <button
                          onClick={() => void toggleAnnStatus(a)}
                          className="rounded-md border border-line/70 px-2 py-0.5 text-xs text-ink-soft hover:border-brand/40 hover:text-brand"
                        >
                          {open ? '标记已处理' : '重新打开'}
                        </button>
                        {annConfirmId === a.id ? (
                          <button
                            onClick={() => void deleteAnn(a.id!)}
                            className="rounded-md bg-danger-solid px-2 py-0.5 text-xs text-white"
                          >
                            确认删除
                          </button>
                        ) : (
                          <button
                            onClick={() => setAnnConfirmId(a.id!)}
                            className="rounded-md border border-line/70 px-2 py-0.5 text-xs text-ink-soft hover:border-brand/40 hover:text-brand"
                          >
                            删除
                          </button>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

/** 一组互斥的排版按钮：选中的那格高亮，值存 localStorage */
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
              {unit && <span className="ml-[1px] text-xs opacity-60">{unit}</span>}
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
 * 章节目录：只渲染视口附近的一截。
 * 2000 章全量铺要挂两千个 button，每次进正文都要重排一遍；这里按固定行高建前缀和，
 * 上下各留一条撑高占位，滚动时二分找首行。
 */
function ChapterList({
  groups,
  hasVols,
  activeId,
  wordsById,
  onPick,
  onKeyDown,
}: {
  groups: VolumeGroup[]
  hasVols: boolean
  activeId: number
  wordsById: Map<number, number>
  onPick: (id: number) => void
  onKeyDown: (e: GridKey) => void
}) {
  type Slot = { kind: 'head'; label: string; n: number } | { kind: 'row'; c: ChapterRow }
  const ref = useRef<HTMLDivElement>(null)
  const slots = useMemo(() => {
    const out: Slot[] = []
    for (const g of groups) {
      if (hasVols) out.push({ kind: 'head', label: g.volume ? volumeLabel(g.volume) : '未分卷', n: g.chapters.length })
      for (const c of g.chapters) out.push({ kind: 'row', c })
    }
    return out
  }, [groups, hasVols])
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

  // 换章（键盘、翻页、跳章）先把它挪进窗口，再滚到眼前
  useEffect(() => {
    const idx = slots.findIndex((s) => s.kind === 'row' && s.c.id === activeId)
    // 当前章被筛掉了：窗口回顶，不然会夹在末尾、列表看着是空的
    if (idx < 0) {
      setWin({ s: 0, e: LIST_WIN })
      return
    }
    setWin((w) => (idx >= w.s && idx < w.e ? w : { s: Math.max(0, idx - 8), e: idx + LIST_WIN }))
    requestAnimationFrame(() =>
      ref.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' }),
    )
  }, [activeId, slots])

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
            key={'h-' + s.label}
            style={{ height: LIST_HEAD }}
            className="flex items-center justify-between gap-2 px-2 text-xs text-ink-soft/85"
          >
            <span className="min-w-0 truncate font-medium">{s.label}</span>
            <span className="shrink-0 tabular-nums">{s.n} 章</span>
          </div>
        ) : (
          <button
            key={s.c.id}
            tabIndex={-1}
            role="option"
            aria-selected={s.c.id === activeId}
            data-active={s.c.id === activeId}
            onClick={() => onPick(s.c.id!)}
            style={{ height: LIST_ROW }}
            className={`flex w-full items-center gap-2 rounded-lg px-2 text-left transition-[color,background-color,border-color,box-shadow,transform,opacity] ${
              s.c.id === activeId ? 'bg-surface shadow-sm' : 'hover:bg-surface/60'
            }`}
          >
            <span className="w-6 shrink-0 text-xs text-ink-soft/85">{s.c.index}</span>
            <span className="min-w-0 flex-1 truncate text-xs">{s.c.title || '未命名'}</span>
            {s.c.status === 'done' && <span className="h-1 w-1 shrink-0 rounded-full bg-brand" title="定稿" />}
            <span className="w-11 shrink-0 text-right text-xs tabular-nums text-ink-soft/85">
              {wordsById.get(s.c.id!) ? wordsById.get(s.c.id!)!.toLocaleString() : '—'}
            </span>
          </button>
        ),
      )}
      {botH > 0 && <div aria-hidden style={{ height: botH }} />}
    </div>
  )
}

function ManuscriptInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  const [params, setParams] = useSearchParams()
  const targetIndex = params.get('index')
  const hitTerm = params.get('hit')
  /** 评审台带过来的批注 id：到了这一章就把抽屉打开 */
  const focusAnn = Number(params.get('ann') || 0) || undefined
  const [activeId, setActiveId] = useState<number | null>(null)
  /** 带上目标章号一起记：换到别的章就不能再拿这个词去定位 */
  const [locate, setLocate] = useState<{ index: number; term: string } | null>(null)
  const wide = useWideLayout()
  /** 专注：章节列表也让位，屏幕上只剩这一章 */
  const [zen, setZen] = useState(false)
  /** 目录筛选：六十章的长篇，找「还没写的」比从头翻快 */
  const [filter, setFilter] = useState<'all' | 'empty' | 'draft' | 'done'>('all')
  const [q, setQ] = useState('')

  const chapters = useLiveQuery(
    () => chaptersOf(projectId),
    [projectId],
  )
  const project = useLiveQuery(() => projectById(projectId), [projectId])
  const volumes = useLiveQuery(
    () => db.volumes.where('projectId').equals(projectId).toArray(),
    [projectId],
  )

  const sorted = useMemo(
    () => [...(chapters ?? [])].sort((a, b) => a.index - b.index),
    [chapters],
  )

  /** 字数只扫一遍：目录、计数、筛选、翻页都要用，别各算各的 */
  const wordsById = useMemo(() => {
    const m = new Map<number, number>()
    for (const c of sorted) m.set(c.id!, countWords(c.content))
    return m
  }, [sorted])

  /** 上次写到第几章：从侧栏点「正文」进来、或者刷新，都回到那一章 */
  const lastKey = `nf:lastChapter:${projectId}`

  useEffect(() => {
    if (!sorted.length) return
    if (targetIndex) {
      const found = sorted.find((c) => c.index === Number(targetIndex))
      if (found) {
        setActiveId(found.id!)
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
    if (!activeId || !sorted.some((c) => c.id === activeId)) {
      const last = Number(localStorage.getItem(lastKey) || '')
      const back = sorted.find((c) => c.index === last)
      setActiveId(back ? back.id! : sorted[0].id!)
    }
  }, [sorted, targetIndex, hitTerm, activeId, setParams, params, lastKey])



  if (!chapters) return <PageSkeleton main="h-72" rows={3} />

  if (!sorted.length) {
    return (
      <EmptyHint>
        还没有章节。
        <Link to="/chapters" className="ml-1 font-medium text-brand underline">
          先去细细纲加一章
        </Link>
      </EmptyHint>
    )
  }

  const active = sorted.find((c) => c.id === activeId) ?? sorted[0]
  const activeIdx = sorted.findIndex((c) => c.id === active.id)
  const prev = activeIdx > 0 ? sorted[activeIdx - 1] : null
  const next = activeIdx >= 0 && activeIdx < sorted.length - 1 ? sorted[activeIdx + 1] : null
  /* 切章的唯一出口：当前章、地址栏、上次章三处一起改。
     原来只有「细纲跳过来」带 index、跳完还把 URL 清空，刷新必然回到第 1 章。 */
  const pick = (id: number) => {
    // 切章前先把内存里的字发起落库，不等 20ms 防抖：
    // 打完最后一个字立刻点目录，卸载会把那个定时器清掉，这一句就只剩救生圈里的副本了。
    void flushAllWrites()
    setActiveId(id)
    const idx = sorted.find((c) => c.id === id)?.index
    if (idx == null) return
    localStorage.setItem(lastKey, String(idx))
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
  const goto = (c: typeof prev) => c && pick(c.id!)
  /** 续写下一章：写完最后一章直接往下写，不用回细纲页加一行再翻回来 */
  const createNext = async () => {
    void flushAllWrites() // 换到新章前，把这一章没落盘的字先发出去
    // 章号必须进事务重查：sorted 是内存快照，两个窗口同时点「续写下一章」会拿到同一个
    // index，之后 ?index= 指向、卷章统计、目录顺序全乱，而且没有任何报错。
    const { id, index: nextIndex } = await db.transaction('rw', db.chapters, async () => {
      const rows = await db.chapters.where('projectId').equals(projectId).toArray()
      const nextIndex = rows.reduce((m, c) => (c.index > m ? c.index : m), 0) + 1
      const id = await db.chapters.add({
        projectId,
        index: nextIndex,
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
      return { id, index: nextIndex }
    })
    setActiveId(Number(id))
    localStorage.setItem(lastKey, String(nextIndex))
    setParams(
      (prev) => {
        const n = new URLSearchParams(prev)
        n.delete('hit')
        n.set('index', String(nextIndex))
        return n
      },
      { replace: true },
    )
  }
  const nextIndex = sorted.length ? sorted[sorted.length - 1].index + 1 : 1
  const total = sorted.reduce((s, c) => s + (wordsById.get(c.id!) ?? 0), 0)

  const hasVols = (volumes ?? []).some((v) => v.fromChapter != null && v.toChapter != null)
  const counts = {
    all: sorted.length,
    empty: sorted.filter((c) => (wordsById.get(c.id!) ?? 0) === 0).length,
    draft: sorted.filter((c) => c.status !== 'done' && (wordsById.get(c.id!) ?? 0) > 0).length,
    done: sorted.filter((c) => c.status === 'done').length,
  }
  const kw = q.trim().toLowerCase()
  const navList = sorted.filter((c) => {
    const words = wordsById.get(c.id!) ?? 0
    if (filter === 'empty' && words > 0) return false
    if (filter === 'draft' && (c.status === 'done' || words === 0)) return false
    if (filter === 'done' && c.status !== 'done') return false
    if (kw && !`${c.index} ${c.title ?? ''}`.toLowerCase().includes(kw)) return false
    return true
  })
  const groups = groupByVolume(navList, volumes ?? [])

  /** 目录用 ↑↓ 走：十章的短篇和六十章的长篇，手都不用去够鼠标 */
  const onListKey = (e: GridKey) => {
    // 方向键走的是「眼下这个筛选结果」，不是全书：筛了「未写」就该在未写里走
    const last = navList.length - 1
    const cur = navList.findIndex((c) => c.id === active.id)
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
    pick(navList[next].id!)
  }

  // 窄屏：不摆双栏（双栏在 390px 上正文只剩 6 字一行），换成「章节选择器 + 满宽正文」
  if (!wide) {
    return (
      <div className="-mx-3 -mb-20 -mt-4 flex h-[calc(100dvh-6.5rem)] flex-col sm:-mx-6 sm:-mt-5">
        <div className="flex shrink-0 items-center gap-2 border-b border-line bg-paper px-3 py-2">
          <select
            value={active.id}
            onChange={(e) => pick(Number(e.target.value))}
            className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 py-1.5 text-[13px] text-ink outline-none"
          >
            {sorted.map((c) => (
              <option key={c.id} value={c.id}>
                第 {c.index} 章 · {c.title || '未命名'}（{wordsById.get(c.id!) ?? 0} 字）
              </option>
            ))}
          </select>
          {project && <ExportMenu project={project} chapters={sorted} />}
          {/* 窄屏原来没有新建章的入口：写完最后一章得回细细纲加一行再翻回来 */}
          <Btn variant="ghost" className="shrink-0 px-2 text-xs" onClick={() => void createNext()}>
            ＋{nextIndex}
          </Btn>
        </div>
        <div className="flex min-h-0 flex-1 flex-col bg-surface">
          <Editor
            key={active.id}
            chapter={active}
            hasPrev={!!prev}
            hasNext={!!next}
            onPrev={() => goto(prev)}
            onNext={() => goto(next)}
            locate={locate && locate.index === active.index ? locate.term : undefined}
            pos={{ at: activeIdx + 1, total: sorted.length }}
            focusAnn={focusAnn}
          />
        </div>
      </div>
    )
  }

  return (
    <div className="-mx-6 -my-6 flex h-[calc(100vh-3rem)]">
      <div className={`${zen ? 'hidden' : 'flex'} w-56 shrink-0 flex-col border-r border-line bg-paper-deep/40`}>
        <div className="flex items-start justify-between gap-2 border-b border-line px-4 py-3">
          <div className="min-w-0">
            <div className="text-xs font-medium">章节</div>
            <div className="mt-0.5 text-xs text-ink-soft/85">
              {sorted.length} 章 · {total.toLocaleString()} 字
            </div>
          </div>
          {project && <ExportMenu project={project} chapters={sorted} />}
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
              className={`rounded-md px-1.5 py-0.5 text-xs tabular-nums transition-colors ${
                filter === k ? 'bg-surface text-ink shadow-sm' : 'text-ink-soft/85 hover:text-ink'
              }`}
            >
              {label} {n}
            </button>
          ))}
          {hasVols && <span className="ml-auto pr-0.5 text-xs text-ink-soft/85">按卷</span>}
        </div>
        {sorted.length > 30 && (
          <div className="border-b border-line px-2.5 py-1.5">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="搜章号 / 标题"
              className="w-full rounded-md border border-line/70 bg-surface px-2 py-1 text-xs text-ink outline-none focus:border-brand"
            />
          </div>
        )}
        {navList.length > 0 && !navList.some((c) => c.id === active.id) && (
          <button
            onClick={() => {
              setFilter('all')
              setQ('')
            }}
            className="border-b border-line px-2.5 py-1 text-left text-xs text-warn-ink-soft transition-colors hover:bg-warn-bg"
          >
            当前第 {active.index} 章被筛掉了 · 显示全部
          </button>
        )}
        <ChapterList
          groups={groups}
          hasVols={hasVols}
          activeId={active.id!}
          wordsById={wordsById}
          onPick={(id) => pick(id)}
          onKeyDown={onListKey}
        />
        <div className="space-y-1 border-t border-line p-2">
          {/* 写完最后一章直接往下写：不用回细纲页加一行再翻回来 */}
          <Btn
            variant="ghost"
            className="w-full text-xs"
            onClick={() => void createNext()}
          >
            + 续写第 {nextIndex} 章
          </Btn>
          <Btn variant="ghost" className="w-full text-xs" onClick={() => pick(sorted[0].id!)}>
            回到第 1 章
          </Btn>
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col bg-surface">
        <Editor
          key={active.id}
          chapter={active}
          hasPrev={!!prev}
          hasNext={!!next}
          onPrev={() => goto(prev)}
          onNext={() => goto(next)}
          locate={locate && locate.index === active.index ? locate.term : undefined}
          zen={zen}
          onZen={setZen}
          pos={{ at: activeIdx + 1, total: sorted.length }}
            focusAnn={focusAnn}
        />
      </div>
    </div>
  )
}

export function ManuscriptPage() {
  return (
    <RequireProject>
      <ManuscriptInner />
    </RequireProject>
  )
}










