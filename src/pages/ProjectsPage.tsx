import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'
import { isDone } from '../lib/chapterStatusValue'
import { projectsByRecent } from '../db/queries'
import { buildTopicCsv } from '../lib/export/topicCsv'
import { downloadFile } from '../lib/export'
import { parseProjectJson } from '../lib/import/projectJson'
import { importProjectData } from '../lib/import/projectImport'

import { useApp } from '../store/app'
import {
  Badge,
  Btn,
  Checkbox,
  EmptyHint,
  Field,
  Input,
  PageHeader,
  PageSkeleton,
  Select,
  Switch,
  TableBox,
  THead,
  Th,
  Tr,
  Td,
} from '../components/ui'
import { Dialog } from '../components/Dialog'
import { Popover } from '../components/Popover'
/* Word/EPUB 解析要连带 ZIP 解压代码，按需加载——否则首屏 #/projects 白吃这几十 KB */
const BodyImportDialog = lazy(() => import('../components/BodyImportDialog').then((m) => ({ default: m.BodyImportDialog })))
import { wordsByProject, projectGroup, GROUP_LABEL } from '../lib/stats'
import { deleteProject, exportProjectJson, softDeleteProject, restoreProject } from '../lib/projects'
import { getDirectionStatus, manuscriptStyleOf } from '../lib/direction'
import { projectStage } from '../lib/pipeline'
import { topicStatus } from '../lib/topic'
import { emptyBoard, normalizeBoard, topicGate, type TopicGate } from '../lib/topicBoard'
import { verdictLabel } from '../lib/options'
import { capacity, DEFAULT_OPS, todayStr, todayStatus } from '../lib/ops'
import { chapterWordsFallback, VOLUME_WORDS, volumeLint } from '../lib/volumes'
import { toast } from '../lib/toast'
import type { ChapterRow, CharacterRow, Project, VolumeRow } from '../db/types'

/** 每本书左边那条色带：同一本书在列表里换位置也能一眼认出来 */
const STRIP = ['#0f6b62', '#b4791f', '#3f6b9c', '#8a5a86', '#a8562f']
const stripOf = (key: string | number) => {
  const s = String(key)
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 9973
  return STRIP[h % STRIP.length]
}

function agoOf(t?: number | null): string {
  if (!t) return '还没动笔'
  const m = Math.floor((Date.now() - t) / 60000)
  if (m < 1) return '刚刚'
  if (m < 60) return `${m} 分钟前`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h} 小时前`
  const d = Math.floor(h / 24)
  if (d < 30) return `${d} 天前`
  return new Date(t).toLocaleDateString('zh-CN')
}

type SortKey = 'updated' | 'words' | 'progress' | 'created'

interface PStat {
  words: number
  done: number
  total: number
  lastWrite: number
  lastEdit: number
  volumes: number
  volumeRows: VolumeRow[]
  settingFilled: number
  dirDone: number
  dirTotal: number
  /** 方向红线数：卡片和「下一步」跟方向页用同一个完成定义 */
  dirBlocked: number
  opsDays: number
  todayWords: number
  monthWords: number
  overdue: number
}

const blank = (): PStat => ({
  words: 0,
  done: 0,
  total: 0,
  lastWrite: 0,
  lastEdit: 0,
  volumes: 0,
  volumeRows: [],
  settingFilled: 0,
  dirDone: 0,
  dirTotal: 10,
  dirBlocked: 0,
  opsDays: 0,
  todayWords: 0,
  monthWords: 0,
  overdue: 0,
})

export function ProjectsPage() {
  const navigate = useNavigate()
  const [confirmId, setConfirmId] = useState<number | null>(null)
  const currentProjectId = useApp((s) => s.currentProjectId)
  const setCurrentProject = useApp((s) => s.setCurrentProject)

  const [creating, setCreating] = useState(false)
  // 顶栏切换器的「+ 新建项目」走 /projects?new=1：落地就把新建框打开，参数随即抹掉
  const [query, setQuery] = useSearchParams()
  useEffect(() => {
    if (query.get('new') !== '1') return
    setCreating(true)
    const next = new URLSearchParams(query)
    next.delete('new')
    setQuery(next, { replace: true })
  }, [query, setQuery])
  // 排期一览默认收起，需要时再展开
  const [showSchedule, setShowSchedule] = useState(false)
  /** 排期表按存稿风险排序：点表头在「按书名」与「按风险」之间切 */
  const [riskFirst, setRiskFirst] = useState(false)
  // 批量模式：多选后批量导出 / 批量软删（进回收站，可恢复）
  const [batchMode, setBatchMode] = useState(false)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [batchConfirm, setBatchConfirm] = useState(false)
  const [title, setTitle] = useState('')
  // 产能目标（可选预填）：新建时一次填好，之后在①选题页查看/调整；项目库编辑不再改写
  const [targetWords, setTargetWords] = useState(0)
  const [dailyWords, setDailyWords] = useState(0)
  const [chapterWords, setChapterWords] = useState(0)

  const [q, setQ] = useState('')
  const [sort, setSort] = useState<SortKey>('updated')
  const [editId, setEditId] = useState<number | null>(null)
  const [form, setForm] = useState({
    title: '',
    pitch: '',
    channel: '',
    finished: false,
    pinned: false,
    cover: '',
  })
  const coverFileRef = useRef<HTMLInputElement>(null)
  const [coverViewer, setCoverViewer] = useState<string | null>(null)
  const [showTrash, setShowTrash] = useState(false)
  const [bodyImportOpen, setBodyImportOpen] = useState(false)
  const [confirmTrashId, setConfirmTrashId] = useState<number | null>(null)

  const projects = useLiveQuery(() => projectsByRecent(), [])
  /* 系列 / 宇宙：库级结构，与单本题材无关（见 lib/genreProfile 的 ALWAYS_OPEN） */
  const universes = useLiveQuery(() => db.universes.toArray(), [])
  const trashed = useLiveQuery(
    () =>
      db.projects
        .toArray()
        .then((rows) => rows.filter((p) => p.deletedAt).sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))),
    [],
  )
  const chapters = useLiveQuery(() => db.chapters.toArray(), [])
  /* 选题的证据层：① 做完没有，不只看表单（见 lib/topicBoard 的 topicOverall）。
     不加载这两张表，卡片就会把「表单填完、证据没齐」的书当成已经推去②。 */
  const topicBoards = useLiveQuery(() => db.topicBoards.toArray(), [])
  const benchmarks = useLiveQuery(() => db.benchmarks.toArray(), [])
  const extras = useLiveQuery(async () => {
    const [dims, tls, fingers, chars, powers, terms, cons, nums, vols, dirs, ops, foreshadows] = await Promise.all([
      db.worldDims.toArray(),
      db.timeline.toArray(),
      db.goldenFingers.toArray(),
      db.characters.toArray(),
      db.powerSystems.toArray(),
      db.terms.toArray(),
      db.constraints.toArray(),
      db.numericFacts.toArray(),
      db.volumes.toArray(),
      db.direction.toArray(),
      db.opsDaily.toArray(),
      db.foreshadows.toArray(),
    ])
    return { dims, tls, fingers, chars, powers, terms, cons, nums, vols, dirs, ops, foreshadows }
  }, [])

  /** 每本书的选题准入（扫榜 / 对标 / 卖点 / 避雷）：与选题页右栏、总览同一个纯函数 */
  const gateOf = useMemo(() => {
    const boards = new Map((topicBoards ?? []).map((b) => [b.projectId, b]))
    const benchCount = new Map<number, number>()
    for (const b of benchmarks ?? []) benchCount.set(b.projectId, (benchCount.get(b.projectId) ?? 0) + 1)
    const cache = new Map<number, TopicGate>()
    return (p: Project): TopicGate => {
      const hit = cache.get(p.id!)
      if (hit) return hit
      const gate = topicGate(normalizeBoard(boards.get(p.id!) ?? emptyBoard(p.id!), p.id!), {
        benchmarkCount: benchCount.get(p.id!) ?? 0,
        pitchLen: (p.pitch ?? '').trim().length,
      })
      cache.set(p.id!, gate)
      return gate
    }
  }, [topicBoards, benchmarks])

  /** 一次算清每本书的进度、各阶段判断要用的计数，卡片里不再各算各的 */
  const view = useMemo(() => {
    const map = new Map<number, PStat>()
    const touch = (pid: number) => {
      let s = map.get(pid)
      if (!s) {
        s = blank()
        map.set(pid, s)
      }
      return s
    }
    const byProject = new Map<number, ChapterRow[]>()
    const projMap = new Map((projects ?? []).map((p) => [p.id!, p]))

    // 字数统一走 lib/stats，和总览同一个口径
    const words = wordsByProject(chapters ?? [])
    for (const [pid, n] of words) touch(pid).words = n

    for (const c of chapters ?? []) {
      const s = touch(c.projectId)
      s.total += 1
      if (isDone(c.status)) s.done += 1
      if (c.writtenAt && c.writtenAt > s.lastWrite) s.lastWrite = c.writtenAt
      if (c.updatedAt > s.lastEdit) s.lastEdit = c.updatedAt
      const arr = byProject.get(c.projectId)
      if (arr) arr.push(c)
      else byProject.set(c.projectId, [c])
    }
    if (extras) {
      for (const v of extras.vols) {
        const s = touch(v.projectId)
        s.volumes += 1
        s.volumeRows.push(v)
      }
      for (const d of extras.dims) touch(d.projectId).settingFilled += 1
      for (const x of extras.tls) touch(x.projectId).settingFilled += 1
      for (const x of extras.fingers) touch(x.projectId).settingFilled += 1
      for (const f of extras.foreshadows) {
        const chs = byProject.get(f.projectId) ?? []
        const maxIndex = chs.reduce((m, c) => Math.max(m, c.index), 0)
        if (!f.resolved && f.planChapter != null && f.planChapter <= maxIndex) touch(f.projectId).overdue += 1
      }
      for (const x of extras.chars) touch(x.projectId).settingFilled += 1
      for (const x of extras.terms) touch(x.projectId).settingFilled += 1
      for (const x of extras.cons) touch(x.projectId).settingFilled += 1
      for (const x of extras.nums) touch(x.projectId).settingFilled += 1
      for (const x of extras.powers) {
        // 力量体系只算「有层级」，空壳不算填了
        if ((x.tiers?.length ?? 0) > 0) touch(x.projectId).settingFilled += 1
      }
      for (const d of extras.dirs) {
        // 和方向页同一个函数：分子分母同源，红线也算进去
        const meta = byProject.get(d.projectId) ?? []
        const st = getDirectionStatus(d, projMap.get(d.projectId), meta, [], manuscriptStyleOf(meta))
        const s = touch(d.projectId)
        s.dirDone = st.completion.done
        s.dirTotal = st.completion.total
        s.dirBlocked = st.blocking.length
      }
      const today = todayStr()
      const monthKey = today.slice(0, 7)
      for (const o of extras.ops) {
        const s = touch(o.projectId)
        s.opsDays += 1
        if (o.date === today) s.todayWords += o.words
        if (o.date.startsWith(monthKey)) s.monthWords += o.words
      }
    }
    return { map, byProject }
  }, [chapters, extras, projects])

  const totalWords = useMemo(
    () => (projects ?? []).reduce((n, p) => n + (view.map.get(p.id!)?.words ?? 0), 0),
    [projects, view],
  )
  const totalDone = useMemo(
    () => (projects ?? []).reduce((n, p) => n + (view.map.get(p.id!)?.done ?? 0), 0),
    [projects, view],
  )
  const totalMonth = useMemo(
    () => (projects ?? []).reduce((n, p) => n + (view.map.get(p.id!)?.monthWords ?? 0), 0),
    [projects, view],
  )
  // 题材分布移到 list 之后，跟随搜索/筛选结果


  const list = useMemo(() => {
    const kw = q.trim().toLowerCase()
    const rows = (projects ?? []).filter((p) => {
      if (!kw) return true
      const hay = [p.title, p.pitch, p.topicLine ?? '', p.genreGroup, ...p.tags, ...p.subGenres].join(' ').toLowerCase()
      return hay.includes(kw)
    })
    const st = (p: Project) => view.map.get(p.id!) ?? blank()
    return [...rows].sort((a, b) => {
      if (sort === 'words') return st(b).words - st(a).words
      if (sort === 'progress') {
        const ra = a.targetWords ? st(a).words / a.targetWords : 0
        const rb = b.targetWords ? st(b).words / b.targetWords : 0
        return rb - ra
      }
      if (sort === 'created') return b.createdAt - a.createdAt
      // 「最近写作」只看章节，不看项目行：改标签/改存稿不会把书顶到最前
      const at = (p: Project) => Math.max(st(p).lastWrite || st(p).lastEdit, p.createdAt)
      return at(b) - at(a)
    })
  }, [projects, q, sort, view])


  /** 项目分组：在写 / 筹备 / 搁置，口径走 stats 纯函数 */
  const groupOf = (p: Project) => {
    const s = view.map.get(p.id!) ?? blank()
    return projectGroup({ hasContent: s.words > 0, lastWrite: s.lastWrite, finished: p.finished })
  }

  /** 分组只有一条口径：在写 / 筹备 / 搁置 / 完结。系列不另造一套分组维度 —— 归属用卡片上的「系列 · 名字」徽标说，入口在档案菜单。 */
  const shelfGroups: Array<{ key: string; label: string; rows: Project[] }> = useMemo(() => {
    const sortRows = (rows: Project[]) =>
      rows.sort((a, b) => Number(b.pinned ?? false) - Number(a.pinned ?? false))
    return (['writing', 'prep', 'stalled', 'done'] as const)
      .map((g) => ({ key: g, label: GROUP_LABEL[g], rows: sortRows(list.filter((p) => groupOf(p) === g)) }))
      .filter((x) => x.rows.length > 0)
  }, [list, view])

  /** 排期表点表头按存稿风险排序：无存稿 → 缓冲紧 → 缓冲够 → 未动笔 / 已完结 */
  const scheduleRows = useMemo(() => {
    if (!riskFirst) return list
    const rank = (p: Project) => {
      const s = view.map.get(p.id!) ?? blank()
      if (p.finished || s.words === 0) return 3
      const cap = capacity({
        targetWords: p.targetWords,
        dailyWords: p.dailyWords,
        written: s.words,
        stockWords: p.stockWords ?? 0,
        restDays: p.restDays ?? 0,
        bufferDays: DEFAULT_OPS.bufferDays,
      })
      return cap ? (cap.risk === 'danger' ? 0 : cap.risk === 'warn' ? 1 : 2) : 3
    }
    return [...list].sort((a, b) => rank(a) - rank(b))
  }, [riskFirst, list, view])

  /** 已经占用的书名（trim 后比），用来挡重名——同名两本在看板和顶部切换器里分不出来 */
  const taken = new Set((projects ?? []).map((p) => p.title.trim()))
  const [dupAsk, setDupAsk] = useState('')

  const create = async (force = false) => {
    const name = title.trim().slice(0, 40)
    if (!name) return
    if (!force && taken.has(name)) {
      setDupAsk(name)
      return
    }
    setDupAsk('')
    const t = now()
    const project: Project = {
      title: name,
      genreGroup: '',
      subGenres: [],
      tags: [],
      pitch: '',
      channel: '',
      // 产能目标新建时可选预填，留 0 表示未定，到①选题页再补/改；项目库编辑不改写
      targetWords: Math.max(0, Math.round(targetWords) || 0),
      chapterWords: chapterWordsFallback(Math.max(0, Math.round(chapterWords))),
      dailyWords: Math.max(0, Math.round(dailyWords) || 0),
      stockWords: 0,
      startDate: new Date().toISOString().slice(0, 10),
      createdAt: t,
      updatedAt: t,
    }
    const id = (await db.projects.add(project)) as number
    setCurrentProject(id)
    setCreating(false)
    setTitle('')
    setTargetWords(0)
    setDailyWords(0)
    setChapterWords(0)
    navigate('/setup')
  }

  /**
   * JSON 回导：只新建、不覆盖。重名自动加「（导入）」，绝不问「要不要覆盖」——
   * 覆盖是不可逆的，而在项目库里多一本是可以删的。
   */
  const importJson = async (file: File) => {
    const text = await file.text()
    const parsed = parseProjectJson(text)
    if (!parsed.ok) {
      toast(`导入失败：${parsed.reason}`, 'error')
      return
    }
    const d = parsed.data

    // kind:'project' 的包带全表 + gid：交给专用导入器，同一份包再导一次落在同一本书
    if (d.format === 'project') {
      const res = await importProjectData(d)
      setCurrentProject(res.projectId)
      const skipNote = d.skipped.length > 0 ? `；${d.skipped.length} 张表本版本暂不导入` : ''
      toast(
        res.created
          ? `已导入《${res.title}》：${res.imported} 行，方向 / 读者 / 力量体系 ${res.keyed} 张${skipNote}`
          : `已并入《${res.title}》：新增 ${res.imported} 行、跳过 ${res.skipped} 行本地已有的同 gid 数据${skipNote}`,
        'ok',
      )
      navigate('/setup')
      return
    }

    const t = now()
    const id = (await db.projects.add({
      title: d.title,
      genreGroup: d.genreGroup,
      subGenres: d.subGenres,
      tags: d.tags ?? [],
      pitch: d.pitch ?? '',
      pitchChecks: d.pitchChecks ?? [],
      topicLine: d.topicLine,
      channel: d.channel ?? '',
      targetWords: d.targetWords ?? 0,
      chapterWords: chapterWordsFallback(d.chapterWords ?? 0),
      dailyWords: d.dailyWords ?? 0,
      stockWords: d.chapters.reduce((n, ch) => n + ch.body.length, 0),
      verdict: d.verdict ?? '',
      verdictNote: d.verdictNote ?? '',
      alternatives: d.alternatives ?? [],
      startDate: new Date().toISOString().slice(0, 10),
      createdAt: t,
      updatedAt: t,
    } as Project)) as number

    // 互操作格式没有 gid / 全表：仍按章节正文导入，人物先落库再换细纲引用
    const charIdMap = new Map<number, number>()
    for (const row of d.characters ?? []) {
      const old = typeof row.id === 'number' ? row.id : null
      const { id: _id, projectId: _projectId, gid: _gid, ...rest } = row
      const newId = (await db.characters.add({ ...rest, projectId: id, createdAt: t, updatedAt: t } as unknown as CharacterRow)) as number
      if (old != null) charIdMap.set(old, newId)
    }

    for (const row of d.volumes ?? []) {
      const { id: _id, projectId: _projectId, gid: _gid, ...rest } = row
      await db.volumes.add({ ...rest, projectId: id, createdAt: t, updatedAt: t } as unknown as VolumeRow)
    }

    for (const ch of d.chapters) {
      await db.chapters.add({
        projectId: id,
        index: ch.index,
        title: ch.title,
        goal: ch.goal ?? '',
        conflict: ch.conflict ?? '',
        hookType: ch.hookType ?? '',
        pleasureType: ch.pleasureType ?? '',
        characterIds: (ch.characterIds ?? []).map((x) => charIdMap.get(x)).filter((x): x is number => typeof x === 'number'),
        tags: ch.tags ?? [],
        sideLine: ch.sideLine ?? '',
        viewpoint: ch.viewpoint ?? '',
        wordTarget: ch.wordTarget ?? 0,
        storyDay: ch.storyDay ?? null,
        content: ch.body,
        status: ch.status,
        writtenAt: ch.writtenAt ?? t,
        createdAt: t,
        updatedAt: t,
      })
    }

    if (d.direction) {
      await db.direction.put({ ...d.direction, projectId: id, updatedAt: d.direction.updatedAt || t })
    }

    setCurrentProject(id)
    const skipNote = d.skipped.length > 0 ? `；${d.skipped.length} 张表本版本暂不导入` : ''
    toast(`已导入《${d.title}》，${d.chapters.length} 章${d.direction ? '，方向已带回' : ''}${skipNote}`, 'ok')
    navigate('/setup')
  }



  const openEdit = (p: Project) => {
    setEditId(p.id!)
    setForm({
      title: p.title,
      pitch: p.pitch ?? '',
      channel: p.channel ?? '',
      finished: p.finished ?? false,
      pinned: p.pinned ?? false,
      cover: p.cover ?? '',
    })
  }

  const saveEdit = async (p: Project) => {
    const name = form.title.trim() || p.title
    // 改名同样挡重名：新建挡了，编辑不能放过去
    const dup = (projects ?? []).some((x) => x.id !== p.id && x.title.trim() === name)
    if (dup) {
      toast(`已经有一本叫《${name}》了，换个名字`, 'error')
      return
    }
    await db.projects.update(p.id!, {
      // 产能计划（目标字数/日更/单章/存稿/休息）统一在①选题页维护，这里不改写，避免两处口径分叉
      title: name,
      pitch: form.pitch.trim(),
      channel: form.channel.trim(),
      finished: form.finished,
      pinned: form.pinned,
      cover: form.cover,
      updatedAt: now(),
    })
    setEditId(null)
    toast('已保存')
  }


  /** 封面压缩：最长边压到 240px，JPEG 0.82，免得大原图撑大 IndexedDB */
  const compressCover = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => {
        const img = new Image()
        img.onload = () => {
          const MAX = 240
          const scale = Math.min(1, MAX / Math.max(img.width, img.height))
          const w = Math.max(1, Math.round(img.width * scale))
          const h = Math.max(1, Math.round(img.height * scale))
          const canvas = document.createElement('canvas')
          canvas.width = w
          canvas.height = h
          const ctx = canvas.getContext('2d')
          if (!ctx) return reject(new Error('无法处理图片'))
          ctx.drawImage(img, 0, 0, w, h)
          resolve(canvas.toDataURL('image/jpeg', 0.82))
        }
        img.onerror = () => reject(new Error('图片读取失败'))
        img.src = String(reader.result)
      }
      reader.onerror = () => reject(new Error('文件读取失败'))
      reader.readAsDataURL(file)
    })

  const go = (p: Project, to: string) => {
    setCurrentProject(p.id!)
    navigate(to)
  }

  // —— 批量模式辅助 ——
  const toggleSelect = (id: number) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  const exitBatch = () => {
    setBatchMode(false)
    setSelected(new Set())
    setBatchConfirm(false)
  }
  const visibleIds = list.map((p) => p.id!).filter((x): x is number => x != null)
  const selectAllVisible = () => setSelected(new Set(visibleIds))
  const clearSelect = () => setSelected(new Set())
  const batchExport = async () => {
    const ids = [...selected]
    if (!ids.length) return
    let ok = 0
    for (const id of ids) {
      try {
        await exportProjectJson(id)
        ok++
      } catch {
        /* 单本失败不中断其余 */
      }
    }
    toast(
      ok === ids.length ? `已导出 ${ok} 本备份` : `导出完成 ${ok}/${ids.length} 本`,
      ok === ids.length ? 'ok' : 'error',
    )
  }
  const batchDelete = async () => {
    const ids = [...selected]
    if (!ids.length) return
    if (!batchConfirm) {
      setBatchConfirm(true)
      toast(`再点一次「确认删除 ${ids.length} 本」：会一起移进回收站，可在下方逐本恢复`, 'info')
      return
    }
    setBatchConfirm(false)
    for (const id of ids) {
      await softDeleteProject(id)
      if (useApp.getState().currentProjectId === id) setCurrentProject(null)
    }
    setSelected(new Set())
    toast(`已把 ${ids.length} 本移入回收站，可在下方恢复`)
  }


  const loading = projects === undefined
  const hasProjects = (projects?.length ?? 0) > 0
  /**
   * 「宇宙 / 系列」要不要出现在档案菜单里（2027-01-02 拍板）。
   *
   * 它是**库级入口**：多本书共用一套世界观，最终在 /universe 里管系列 —— 与单本题材无关。
   * 关掉它会让「都市三部曲共用世界观」这件事没有入口，所以判据落在「库里有没有系列这回事」：
   *
   *   · 已经有系列行 → 一定要能进去（不然建了系列就找不回来了）；
   *   · 库里有 ≥2 本书 → 可以现在建一个系列（universeHint 也说「至少两本才需要共享设定」）；
   *   · 任一本是同人 / 穿书 → 单本也进得去（这类书的系列是常态）。
   *
   * 一本书的库（既没系列也不是同人）不显示：点进去只有一页空说明，那是误导。
   */
  const universeEligible =
    (universes?.length ?? 0) > 0 ||
    (projects?.length ?? 0) >= 2 ||
    (projects ?? []).some(
      (p) =>
        p.channel === '同人衍生小说' ||
        (p.subGenres ?? []).some((s) => s === '穿书/穿游' || s === '同人衍生小说'),
    )
  /** 卡片上标明这本书属于哪个系列：建了系列却在库看不出归属，等于没建 */
  const universeNameOf = (p: Project) => (universes ?? []).find((u) => u.id === p.universeId)?.name ?? ''

  // 数据还没回来前别先闪「还没有项目」：undefined 是加载中，不是空库
  if (loading) return <PageSkeleton stats={4} rows={4} />

  return (
    <div className="space-y-4">
      <PageHeader
        title="项目库"
        desc="一个项目 = 一本书。所有设定、大纲、细纲、正文都挂在项目下，互不串味。"
        actions={
          <>
            {hasProjects && (
              <Btn variant={batchMode ? 'primary' : 'ghost'} onClick={() => (batchMode ? exitBatch() : setBatchMode(true))}>
                {batchMode ? '退出批量' : '批量'}
              </Btn>
            )}

            <Popover
              align="right"
              label="档案"
              panelClassName="w-56 rounded-xl border border-line bg-surface p-1 shadow-xl"
              trigger={({ open, toggle }) => (
                <Btn variant="ghost" aria-expanded={open} onClick={toggle} title="档案：导出清单 / 导入备份 / 导入正文">
                  档案
                </Btn>
              )}
            >
              {(close) => (
                <div className="space-y-0.5">
                  {hasProjects && (
                    <button
                      type="button"
                      className="min-h-7 w-full rounded-md px-2.5 py-1.5 text-left text-small text-ink transition-colors hover-solid"
                      onClick={() => {
                        close()
                        downloadFile(buildTopicCsv(projects ?? []))
                      }}
                    >
                      导出清单 CSV
                    </button>
                  )}
                  {universeEligible && (
                    <button
                      type="button"
                      data-testid="menu-universe"
                      className="min-h-7 w-full rounded-md px-2.5 py-1.5 text-left text-small text-ink transition-colors hover-solid"
                      onClick={() => {
                        close()
                        navigate('/universe')
                      }}
                    >
                      宇宙 / 系列（多书共用世界观）
                    </button>
                  )}
                  <label className="block w-full cursor-pointer rounded-md px-2.5 py-1.5 text-left text-small text-ink transition-colors hover-solid">
                    导入 JSON 备份
                    <input
                      type="file"
                      accept="application/json,.json"
                      className="sr-only"
                      onChange={(e) => {
                        const f = e.target.files?.[0]
                        e.currentTarget.value = ''
                        close()
                        if (f) void importJson(f)
                      }}
                    />
                  </label>
                  {hasProjects && (
                    <button
                      type="button"
                      className="min-h-7 w-full rounded-md px-2.5 py-1.5 text-left text-small text-ink transition-colors hover-solid"
                      onClick={() => {
                        close()
                        setBodyImportOpen(true)
                      }}
                    >
                      导入 Word / EPUB 正文
                    </button>
                  )}
                </div>
              )}
            </Popover>
            <Btn variant="primary" onClick={() => setCreating(true)}>
              + 新建项目
            </Btn>
          </>
        }
      />


      {bodyImportOpen && (
        <Suspense fallback={<div className="p-4 text-small text-ink-soft">正在打开导入工具…</div>}>
          <BodyImportDialog onClose={() => setBodyImportOpen(false)} />
        </Suspense>
      )}

      {hasProjects && (
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 rounded-xl border border-line bg-surface px-4 py-3">
          <div className="text-small text-ink-soft">
            <span className="text-stat font-semibold text-ink">{projects.length}</span> 本
          </div>
          <div className="text-small text-ink-soft">
            <span className="text-stat font-semibold text-ink tabular-nums">{totalWords.toLocaleString()}</span> 字
          </div>
          <div className="text-small text-ink-soft">
            <span className="text-stat font-semibold text-ink tabular-nums">{totalDone}</span> 章定稿
          </div>
          <div className="text-small text-ink-soft">
            <span className="text-stat font-semibold text-ink tabular-nums">{totalMonth.toLocaleString()}</span> 字 · 本月台账
          </div>
        </div>
      )}

      {batchMode && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-brand/25 bg-brand/8 px-4 py-2.5">
          <span className="text-small text-ink-soft">
            已选 <span className="font-semibold text-ink tabular-nums">{selected.size}</span> 本
          </span>
          {/* 第29项：常规操作成一区，危险操作单独隔开并左移；批量导出是主操作样式 */}
          <Btn variant="ghost" className="px-2 py-1" onClick={selectAllVisible}>全选可见</Btn>
          <Btn variant="ghost" className="px-2 py-1" onClick={clearSelect}>清空</Btn>
          <Btn className="px-2 py-1" disabled={!selected.size} onClick={batchExport}>批量导出</Btn>
          <span className="mx-1 h-4 w-px bg-line" />
          <Btn
            variant={batchConfirm ? 'danger' : 'ghost'}
            className="px-2 py-1"
            disabled={!selected.size}
            onClick={batchDelete}
            title="软删除：进入回收站，7 天内可恢复"
          >
            {batchConfirm ? `确认删除 ${selected.size} 本` : '批量删除'}
          </Btn>
          {batchConfirm && <span className="text-small text-danger-ink">再点一次确认；书进回收站，可恢复</span>}
        </div>
      )}


      {(projects?.length ?? 0) > 1 && (
        <div className="rounded-xl border border-line bg-surface p-4">
          <button
            type="button"
            onClick={() => setShowSchedule((v) => !v)}
            className="min-h-7 flex w-full items-baseline justify-between gap-2 text-left"
          >
            <span className="text-body font-medium">排期一览</span>
            <span className="flex items-center gap-2 text-small text-ink-soft/85">
              按当前日更测算完本日与存稿风险
              <span>{showSchedule ? '收起 ▲' : '展开 ▼'}</span>
            </span>
          </button>
          {showSchedule && (
            <div className="mt-2">
              <TableBox minWidth={520}>
                <caption className="sr-only">排期一览：各书进度、日更、预计完本与存稿风险</caption>
                <THead>
                  <tr>
                    <Th>书名</Th>
                    <Th>进度</Th>
                    <Th>日更</Th>
                    <Th>预计完本</Th>
                    <Th aria-sort={riskFirst ? 'ascending' : 'none'}>
                      <button
                        type="button"
                        className="min-h-7 inline-flex items-center gap-1 hover:text-ink"
                        onClick={() => setRiskFirst((v) => !v)}
                        title="按存稿风险排序：无存稿的排最前"
                      >
                        存稿风险
                        <span aria-hidden className="text-ink-soft/60">
                          {riskFirst ? '↑' : '↕'}
                        </span>
                      </button>
                    </Th>
                  </tr>
                </THead>
                <tbody>
                  {scheduleRows.map((p) => {
                    const s = view.map.get(p.id!) ?? blank()
                    const cap = capacity({
                      targetWords: p.targetWords,
                      dailyWords: p.dailyWords,
                      written: s.words,
                      stockWords: p.stockWords ?? 0,
                      restDays: p.restDays ?? 0,
                      bufferDays: DEFAULT_OPS.bufferDays,
                    })
                    return (
                      <Tr key={p.id}>
                        <Td>
                          {p.title}
                          {p.finished && (
                            <>
                              {' '}
                              <Badge tone="brand">完结</Badge>
                            </>
                          )}
                        </Td>
                        <Td className="tabular-nums">
                          {s.words.toLocaleString()} / {p.targetWords ? p.targetWords.toLocaleString() : '未设'}
                        </Td>
                        <Td className="tabular-nums">{p.dailyWords.toLocaleString()}</Td>
                        <Td>
                          {p.finished
                            ? '已完结'
                            : s.words > 0 && cap
                              ? cap.finishDate
                              : s.words === 0
                                ? '尚未动笔'
                                : '未设日更'}
                        </Td>
                        <Td>
                          {p.finished ? (
                            <Badge tone="neutral">—</Badge>
                          ) : s.words > 0 && cap ? (
                            <Badge tone={cap.risk === 'ok' ? 'brand' : cap.risk === 'warn' ? 'warn' : 'danger'}>
                              {cap.risk === 'ok' ? '缓冲够' : cap.risk === 'warn' ? '缓冲紧' : '无存稿'}
                            </Badge>
                          ) : (
                            <Badge tone="neutral">—</Badge>
                          )}
                        </Td>
                      </Tr>
                    )
                  })}
                </tbody>
              </TableBox>
            </div>
          )}
        </div>
      )}

      {creating && (
        <Dialog
          label="新建项目"
          onClose={() => setCreating(false)}
          panelClassName="w-full max-w-lg rounded-2xl border border-line bg-surface p-5 shadow-2xl"
        >
          <div className="text-sm font-semibold">新建项目</div>
          <div className="mt-3 space-y-4">
            <Field label="书名（可先随便写，后面在①选题再定）" required>
              <Input
                autoFocus
                value={title}
                maxLength={40}
                placeholder="例如：我在规则怪谈里当物业"
                onChange={(e) => {
                  setTitle(e.target.value)
                  setDupAsk('')
                }}
                onKeyDown={(e) => e.key === 'Enter' && void create()}
              />
            </Field>
            <div className="grid gap-3 grid-cols-3">
              <Field label="目标字数（可选）" hint="决定进度条，留空稍后填">
                <Input
                  type="number"
                  step={10000}
                  min={0}
                  value={targetWords || ''}
                  placeholder="可稍后填"
                  onChange={(e) => setTargetWords(Number(e.target.value))}
                />
              </Field>
              <Field label="日更字数（可选）" hint="只用于产能测算">
                <Input
                  type="number"
                  step={500}
                  min={0}
                  value={dailyWords || ''}
                  placeholder="可稍后填"
                  onChange={(e) => setDailyWords(Number(e.target.value))}
                />
              </Field>
              <Field label="单章字数（可选）" hint={`不填默认 ${VOLUME_WORDS.fallbackChapterWords}`}>
                <Input
                  type="number"
                  step={500}
                  min={0}
                  value={chapterWords || ''}
                  placeholder={`默认 ${VOLUME_WORDS.fallbackChapterWords}`}
                  onChange={(e) => setChapterWords(Number(e.target.value))}
                />
              </Field>
            </div>
          </div>
          <p className="mt-2 text-small leading-relaxed text-ink-soft/85">
            这三项都可留空，建好书后在 ① 选题里补；之后也只在 ① 选题改，项目库这里不重复编辑。
          </p>
          {dupAsk && (
            <div className="mt-3 rounded-lg border border-warn-line bg-warn-bg px-3 py-2 text-small leading-relaxed text-warn-ink">
              已经有一本叫《{dupAsk}》了，两本同名在看板和顶部切换器里分不出来。
              <button className="min-h-7 ml-2 underline" onClick={() => void create(true)}>
                还是新建
              </button>
              <button className="min-h-7 ml-2 underline" onClick={() => setDupAsk('')}>
                改个名
              </button>
            </div>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <Btn variant="ghost" onClick={() => setCreating(false)}>
              取消
            </Btn>
            <Btn variant="primary" disabled={!title.trim()} onClick={() => void create()}>
              创建并进入选题
            </Btn>
          </div>
        </Dialog>
      )}

      {!hasProjects ? (
        <div className="space-y-3">
          <EmptyHint>
            <div className="text-sm font-semibold text-ink">还没有项目</div>
            <p className="mt-3 text-left text-small leading-relaxed text-ink-soft">
              点右上角「+ 新建项目」，书名先随便写，后面在 ① 选题再定。
            </p>
          </EmptyHint>
          <div className="flex flex-wrap gap-2">
            <Btn variant="primary" onClick={() => setCreating(true)}>
              + 新建第一本
            </Btn>
          </div>
        </div>
      ) : (
        <>
          {(
            <div className="flex flex-wrap items-center gap-2">
              <Input
                aria-label="搜索书名、标签、卖点"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="搜书名、标签、卖点"
                className="w-full max-w-[240px] text-small"
              />
              <Select
                width="auto"
                aria-label="排序方式"
                value={sort}
                onChange={(e) => setSort(e.target.value as SortKey)}
                className="w-[132px] shrink-0 text-small"
              >
                <option value="updated">最近写作</option>
                <option value="words">字数最多</option>
                <option value="progress">进度最靠前</option>
                <option value="created">最近开书</option>
              </Select>
              <span className="text-small text-ink-soft/85">
                {q.trim() ? `匹配 ${list.length} 本` : `共 ${list.length} 本`}
              </span>
              {q.trim() && (
                <button
                  onClick={() => setQ('')}
                  className="min-h-7 text-small text-ink-soft underline decoration-line underline-offset-2 hover:text-ink"
                >
                  清掉搜索
                </button>
              )}
            </div>
          )}

          {list.length === 0 ? (
            <div className="rounded-xl border border-dashed border-line px-4 py-10 text-center text-small text-ink-soft">
              没有匹配「{q.trim()}」的书。
            </div>
          ) : (
            <div className="space-y-5">
              {shelfGroups.map((grp) => {
                const rows = grp.rows
                return (
                  <section key={grp.key}>
                    <div className="mb-2 flex items-center gap-2 text-small text-ink-soft/85">
                      <span className="font-medium text-ink">{grp.label}</span>
                      <span className="tabular-nums text-ink-soft/60">{rows.length} 本</span>
                      <span className="h-px flex-1 bg-line/70" />
                    </div>
                    <div className="grid grid-cols-[repeat(auto-fit,minmax(420px,1fr))] gap-3">
                      {rows.map((p) => {
                const s = view.map.get(p.id!) ?? blank()
                const chs = view.byProject.get(p.id!) ?? []
                /* 证据没齐的书不能推到②：主按钮写「证据 2/4 · 去补」，和选题页说同一句话 */
                const gate = gateOf(p)
                const stage = projectStage({
                  project: p,
                  chapters: chs,
                  settingFilled: s.settingFilled,
                  volumes: s.volumeRows,
                  dirDone: s.dirDone,
                  dirTotal: s.dirTotal,
                  dirBlocking: s.dirBlocked,
                  volumeBlocking: volumeLint(s.volumeRows, chs, {
                    targetWords: p.targetWords,
                    chapterWords: p.chapterWords,
                  }).filter((i) => i.level === 'red').length,
                  opsDays: s.opsDays,
                  lastWrite: s.lastWrite,
                  topicGate: { ok: gate.ok, done: gate.done, total: gate.total },
                })
                const topic = topicStatus(p)
                const pct = p.targetWords ? Math.min(100, (s.words / p.targetWords) * 100) : 0
                const cap = capacity({
                  targetWords: p.targetWords,
                  dailyWords: p.dailyWords,
                  written: s.words,
                  stockWords: p.stockWords ?? 0,
                  restDays: p.restDays ?? 0,
                  bufferDays: DEFAULT_OPS.bufferDays,
                })
                // 今日产能并入卡片，不再单列一张「今日待写」表
                const st = todayStatus({ dailyWords: p.dailyWords, todayWords: s.todayWords, lastWrite: s.lastWrite })
                const isCurrent = currentProjectId === p.id
                const edit = editId === p.id

                return (
                  <article
                    key={p.id}
                    className={`relative overflow-hidden rounded-xl border bg-surface ${
                      isCurrent ? 'border-brand/45' : 'border-line'
                    }`}
                  >
                    <span aria-hidden className="absolute inset-y-0 left-0 w-[3px]" style={{ background: stripOf(p.id!) }} />

                    {edit ? (
                      <div className="space-y-3 p-4 pl-5">
                        <div>
                          <div className="mb-1 text-small text-ink-soft">封面（可选）</div>
                          <div className="flex items-center gap-3">
                            {form.cover ? (
                              <img
                                src={form.cover}
                                alt="封面预览"
                                className="h-16 w-12 rounded-lg object-cover ring-1 ring-line"
                              />
                            ) : (
                              <button
                                type="button"
                                onClick={() => coverFileRef.current?.click()}
                                className="flex h-16 w-12 items-center justify-center rounded-lg border border-dashed border-line text-small text-ink-soft transition-colors hover:border-brand hover:text-brand"
                              >
                                上传
                              </button>
                            )}
                            <div className="flex flex-col gap-1">
                              {form.cover && (
                                <Btn
                                  variant="ghost"
                                  className="px-2 py-1 text-small"
                                  onClick={() => coverFileRef.current?.click()}
                                >
                                  更换
                                </Btn>
                              )}
                              {form.cover && (
                                <Btn
                                  variant="ghost"
                                  className="px-2 py-1 text-small"
                                  onClick={() => setForm({ ...form, cover: '' })}
                                >
                                  移除
                                </Btn>
                              )}
                            </div>
                          </div>
                          <input
                            ref={coverFileRef}
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={async (e) => {
                              const file = e.target.files?.[0]
                              e.target.value = ''
                              if (!file) return
                              try {
                                const dataUrl = await compressCover(file)
                                setForm({ ...form, cover: dataUrl })
                              } catch (err) {
                                toast(err instanceof Error ? err.message : '封面处理失败', 'error')
                              }
                            }}
                          />
                        </div>
                        <Field label="书名" required>
                          <Input
                            autoFocus
                            value={form.title}
                            onChange={(e) => setForm({ ...form, title: e.target.value })}
                            onKeyDown={(e) => e.key === 'Enter' && saveEdit(p)}
                          />
                        </Field>
                        <Field label="一句话卖点（谁 + 困境 + 手段 + 回报）">
                          <Input
                            value={form.pitch}
                            maxLength={120}
                            placeholder="穿进怪谈副本当物业，靠修 bug 活下来还顺手收租。"
                            onChange={(e) => setForm({ ...form, pitch: e.target.value })}
                          />
                        </Field>
                        <div className="grid gap-3 grid-cols-2">
                          <Field label="频道" hint="如男频 / 女频，可留空">
                            <Input
                              value={form.channel}
                              maxLength={20}
                              placeholder="男频"
                              onChange={(e) => setForm({ ...form, channel: e.target.value })}
                            />
                          </Field>
                        </div>

                        <label className="flex items-center gap-2 text-small text-ink-soft">
                          <Switch
                            checked={form.pinned}
                            onChange={(v) => setForm({ ...form, pinned: v })}
                            label="置顶本书"
                          />
                          置顶：在所属分组内排到最前
                        </label>
                        <label className="flex items-center gap-2 text-small text-ink-soft">
                          <Switch
                            checked={form.finished}
                            onChange={(v) => setForm({ ...form, finished: v })}
                            label="标记本书已完结"
                          />
                          本书已完结，移入「完结」组，不再按搁置提醒
                        </label>
                        <div className="text-small text-ink-soft/85">
                          题材分类、选题结论，以及目标字数 / 日更 / 单章 / 存稿等产能计划都在
                          <button className="min-h-7 mx-1 underline" onClick={() => go(p, '/setup')}>
                            ① 选题页
                          </button>
                          维护；这里只改书名、卖点、频道、封面和置顶 / 定稿。
                        </div>
                        <div className="flex justify-end gap-2">
                          <Btn variant="ghost" onClick={() => setEditId(null)}>
                            取消
                          </Btn>
                          <Btn variant="primary" onClick={() => saveEdit(p)}>
                            保存
                          </Btn>
                        </div>
                      </div>
                    ) : (
                      <div
                        className={`group p-4 pl-5${batchMode ? '' : ' cursor-pointer'}`}
                        title={batchMode ? undefined : '点卡片打开总览'}
                        onClick={(e) => {
                          if (batchMode) return
                          // 点到按钮 / 复选框 / 链接不冒泡，只让空白处进总览
                          if ((e.target as HTMLElement).closest('button, input, a, label')) return
                          go(p, '/overview')
                        }}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {batchMode && (
                                <Checkbox
                                  className="mt-3"
                                  checked={selected.has(p.id!)}
                                  onChange={() => toggleSelect(p.id!)}
                                  aria-label={`选择《${p.title}》`}
                                />
                              )}
                              {p.cover ? (
                                /* 第27项：封面放大做成按钮，Tab 可达、Enter 可开 */
                                <button
                                  type="button"
                                  title="看封面大图"
                                  aria-label={`放大《${p.title}》封面`}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setCoverViewer(p.cover!)
                                  }}
                                  className="min-h-7 shrink-0 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                                >
                                  <img
                                    src={p.cover}
                                    alt=""
                                    className="h-10 w-10 cursor-zoom-in rounded-lg object-cover ring-1 ring-line transition-opacity hover:opacity-90"
                                  />
                                </button>
                              ) : (
                                <span
                                  aria-hidden
                                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-base font-semibold text-white"
                                  style={{ background: stripOf(p.id!) }}
                                >
                                  {p.title.trim().slice(0, 1) || '?'}
                                </span>
                              )}
                              {/* 页面只有 h1，卡片标题用 h2：跳级会被读屏当成结构错误 */}
                              <h2 className="truncate text-sm font-semibold">{p.title}</h2>
                              {/* 第28项：状态徽标只留一个最高优先，避免书名旁先堆三个 */}
                              {p.pinned ? (
                                <Badge tone="warn">置顶</Badge>
                              ) : p.finished ? (
                                <Badge tone="brand">完结</Badge>
                              ) : isCurrent ? (
                                <Badge tone="brand">当前</Badge>
                              ) : null}
                              <Badge>第 {stage.n} 步 · {stage.label}</Badge>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-small text-ink-soft/85">
                              <span>{s.lastWrite ? `上次动笔 ${agoOf(s.lastWrite)}` : '还没动笔'}</span>
                            </div>
                          </div>
                          <Popover
                            align="right"
                            label={`《${p.title}》更多操作`}
                            panelClassName="w-36 rounded-lg border border-line bg-surface p-1 shadow-xl"
                            trigger={({ open, toggle }) => (
                              <Btn
                                variant="ghost"
                                className="px-2 py-1 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                                aria-label={`《${p.title}》更多操作`}
                                aria-expanded={open}
                                onClick={toggle}
                              >
                                ⋯
                              </Btn>
                            )}
                          >
                            {(close) => (
                              <div className="space-y-0.5">
                                <button
                                  type="button"
                                  className="min-h-7 w-full rounded-md px-2.5 py-1.5 text-left text-small text-ink transition-colors hover-solid"
                                  onClick={() => {
                                    close()
                                    openEdit(p)
                                  }}
                                >
                                  编辑
                                </button>
                                <button
                                  type="button"
                                  className="min-h-7 w-full rounded-md px-2.5 py-1.5 text-left text-small text-ink transition-colors hover-solid"
                                  onClick={() => {
                                    close()
                                    void (async () => {
                                      try {
                                        const name = await exportProjectJson(p.id!)
                                        toast(`已导出 ${name}`)
                                      } catch (e) {
                                        toast(e instanceof Error ? e.message : '导出失败', 'error')
                                      }
                                    })()
                                  }}
                                >
                                  导出 JSON
                                </button>
                                <button
                                  type="button"
                                  className="min-h-7 w-full rounded-md px-2.5 py-1.5 text-left text-small text-danger-ink transition-colors hover-solid"
                                  onClick={() => {
                                    close()
                                    setConfirmId(p.id!)
                                  }}
                                >
                                  删除…
                                </button>
                              </div>
                            )}
                          </Popover>
                        </div>

                        {/* 徽标墙收敛：只留题材/频道/规模三个真正的状态位，
                            子题材、标签、历史决定降为一行小字，细节进 title。 */}
                        <div className="mt-2 flex flex-wrap items-center gap-1">
                          {p.genreGroup ? <Badge tone="brand">{p.genreGroup}</Badge> : <Badge tone="danger">未选题</Badge>}
                          {universeNameOf(p) && (
                            <Badge tone="muted" title={`属于系列「${universeNameOf(p)}」：几本书共用世界观，在「宇宙 / 系列」里管`}>
                              <span data-testid="card-universe">系列 · {universeNameOf(p)}</span>
                            </Badge>
                          )}
                          {p.channel && <Badge>{p.channel}</Badge>}
                          {s.volumes > 0 && <Badge tone="muted">{s.volumes} 卷</Badge>}
                          {topic.level === 'partial' && (
                            <Badge tone="muted" title="选题体检（表单 7 项）未全部通过">选题 {topic.passed}/{topic.total}</Badge>
                          )}
                          {/* 表单过了、证据没齐：这张书看着「选题已完成」，其实还留在① */}
                          {topic.level === 'ready' && !gate.ok && (
                            <Badge tone="warn" title={`表单 ${topic.passed}/${topic.total} 已填完，市场证据还差 ${gate.total - gate.done} 项`}>
                              证据 {gate.done}/{gate.total}
                            </Badge>
                          )}
                        </div>
                        {((p.subGenres ?? []).length > 0 || (p.tags ?? []).length > 0 || p.verdict) && (
                          <div
                            className="mt-1 line-clamp-2 text-label leading-relaxed text-ink-soft/85"
                            title={[
                              p.verdict ? `历史决定：${verdictLabel(p.verdict)}` : '',
                              (p.subGenres ?? []).join(' / '),
                              (p.tags ?? []).map((x) => `#${x}`).join(' '),
                            ].filter(Boolean).join(' · ')}
                          >
                            {[...(p.subGenres ?? []), ...(p.tags ?? []).map((x) => `#${x}`)].join(' · ')}
                          </div>
                        )}

                        <p title={p.pitch} className="mt-3 line-clamp-2 text-small leading-relaxed text-ink-soft">
                          {p.pitch || '卖点还没写。到①选题把它压成一句话。'}
                        </p>

                        <div className="mt-3 space-y-1.5">
                          <div
                            className="h-1 overflow-hidden rounded-full bg-line"
                            role="progressbar"
                            aria-valuenow={Math.round(pct)}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-label={`${p.title} 写作进度 ${Math.round(pct)}%`}
                          >
                            <div
                              className="bar-grow h-full min-w-[2px] rounded-full"
                              style={{ width: `${pct}%`, background: stripOf(p.id!) }}
                            />
                          </div>
                          <div className="flex flex-wrap justify-between gap-x-3 text-small text-ink-soft/85">
                            <span className="tabular-nums">
                              {s.words.toLocaleString()} / {p.targetWords ? p.targetWords.toLocaleString() : '未设'} 字 ·{' '}
                              {p.targetWords ? `${pct > 0 && pct < 1 ? pct.toFixed(2) : pct.toFixed(1)}%` : '目标待定'}
                            </span>
                            <span>
                              细纲 {s.total} 章 · 定稿 {s.done} 章
                            </span>
                          </div>
                        </div>

                        {!p.finished && s.words > 0 && cap && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-small text-ink-soft/85">
                            <span>预计完本 {cap.finishDate}</span>
                            <span>·</span>
                            <span>剩 {cap.calendarDays} 天</span>
                            <span>·</span>
                            <span>存稿 {cap.stockDays} 天</span>
                            <Badge tone={cap.risk === 'ok' ? 'brand' : cap.risk === 'warn' ? 'warn' : 'danger'}>
                              {cap.risk === 'ok' ? '缓冲够' : cap.risk === 'warn' ? '缓冲紧' : '无存稿'}
                            </Badge>
                          </div>
                        )}
                        {!p.finished && p.dailyWords > 0 && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-small text-ink-soft/85">
                            <span>
                              今日 {s.todayWords.toLocaleString()} / {p.dailyWords.toLocaleString()} 字
                            </span>
                            <Badge tone={st.tone}>{st.label}</Badge>
                          </div>
                        )}
                        {p.finished ? (
                          <div className="mt-3 flex items-center gap-2 border-t border-line/70 pt-3">
                            <Btn variant="primary" className="min-w-[9rem]" onClick={() => go(p, '/overview')}>
                              打开总览
                            </Btn>
                          </div>
                        ) : (
                          <div className="mt-3 flex items-center gap-2 border-t border-line/70 pt-3">
                            <Btn variant="primary" className="min-w-[9rem]" onClick={() => go(p, stage.to)}>
                              {stage.cta}
                            </Btn>
                            <Btn variant="ghost" onClick={() => go(p, '/overview')}>
                              总览
                            </Btn>
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          </section>
        )
      })}
    </div>
          )}
        </>
      )}

      {/* 回收站：软删的书在这里，可恢复或彻底删除 */}
      {(trashed?.length ?? 0) > 0 && (
        <div className="rounded-xl border border-line bg-surface p-4">
          <button
            type="button"
            onClick={() => setShowTrash((v) => !v)}
            className="min-h-7 flex w-full items-baseline justify-between gap-2 text-left"
          >
            <span className="text-body font-medium text-ink-soft">回收站（{trashed!.length}）</span>
            <span className="text-small text-ink-soft/85">{showTrash ? '收起 ▲' : '展开 ▼'}</span>
          </button>
          {showTrash && (
            <ul className="mt-2 space-y-1.5">
              {trashed!.map((t) => (
                <li key={t.id} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-small font-medium">{t.title}</div>
                    <div className="text-small text-ink-soft/85">
                      删于 {new Date(t.deletedAt!).toLocaleDateString('zh-CN')} · 7 天内可恢复
                    </div>
                  </div>
                  <Btn
                    variant="ghost"
                    className="px-2 py-1 text-small"
                    aria-label={`恢复《${t.title}》`}
                    onClick={async () => {
                      await restoreProject(t.id!)
                      toast(`已恢复《${t.title}》`)
                    }}
                  >
                    恢复
                  </Btn>
                  <Btn
                    variant={confirmTrashId === t.id ? 'danger' : 'ghost'}
                    className="px-2 py-1 text-small"
                    aria-label={confirmTrashId === t.id ? `确认彻底删除《${t.title}》` : `彻底删除《${t.title}》`}
                    onClick={async () => {
                      if (confirmTrashId !== t.id) {
                        setConfirmTrashId(t.id!)
                        toast('再点一次「确认彻底删」：这本书和正文会从本机与云端一起删除，无法恢复', 'error')
                        return
                      }
                      setConfirmTrashId(null)
                      await deleteProject(t.id!)
                      toast(`已彻底删除《${t.title}》`)
                    }}
                  >
                    {confirmTrashId === t.id ? '确认彻底删' : '彻底删除'}
                  </Btn>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {confirmId != null &&
        (() => {
          const target = (projects ?? []).find((x) => x.id === confirmId)
          if (!target) return null
          return (
            <Dialog
              label="删除项目"
              onClose={() => setConfirmId(null)}
              panelClassName="w-full max-w-sm rounded-2xl border border-line bg-surface p-5 shadow-2xl"
            >
              <div className="text-sm font-semibold">把《{target.title}》移入回收站？</div>
              <p className="mt-2 text-small leading-relaxed text-ink-soft">
                设定、细纲、正文都留着。7 天内在页面最下方「回收站」可以恢复；真要彻底删掉，再去回收站删一次。
              </p>
              <div className="mt-4 flex justify-end gap-2">
                <Btn variant="ghost" onClick={() => setConfirmId(null)}>
                  取消
                </Btn>
                <Btn
                  variant="danger"
                  onClick={async () => {
                    const id = target.id!
                    setConfirmId(null)
                    // 软删：先进回收站，不级联清空，可在下方恢复
                    await softDeleteProject(id)
                    if (useApp.getState().currentProjectId === id) setCurrentProject(null)
                    toast(`已把《${target.title}》移入回收站，可在下方恢复`)
                  }}
                >
                  移入回收站
                </Btn>
              </div>
            </Dialog>
          )
        })()}

      {coverViewer && (
        <Dialog
          label="封面大图"
          onClose={() => setCoverViewer(null)}
          panelClassName="max-w-[720px] max-h-[600px]"
        >
          <img
            src={coverViewer}
            alt="封面大图"
            className="max-h-[520px] max-w-full rounded-lg object-contain"
          />
        </Dialog>
      )}
    </div>
  )
}
