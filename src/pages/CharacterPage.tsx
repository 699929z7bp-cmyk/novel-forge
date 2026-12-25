import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'

import { EntityList } from '../components/EntityList'
import { RowMaterial } from '../components/RowMaterial'
import { RelationEditor } from '../components/RelationEditor'
import type { RelFilter } from '../lib/relationFilter'
import { RelationGraph } from '../components/RelationGraph'
import { RequireProject } from '../components/RequireProject'
import { NextStepBar } from '../components/NextStepBar'
import { Badge, Btn, PageHeader, Section, Select } from '../components/ui'
import { exportCard, exportCardSheet, personCard } from '../lib/export/card'
import { useApp } from '../store/app'
import { charFields } from '../lib/charFields'
import { CharacterDialog } from '../components/CharacterDialog'
import { CHAR_TIERS, TIER_DEFS, inferTier, missingMust, tierSummary } from '../lib/charTiers'
import type { FieldDef } from '../components/EntityList'
import type { CharacterRow } from '../db/types'
import { CHAR_SORTS, manualOrder, sortCharacters, type CharSort } from '../lib/charSort'
import { CHARACTER_ROLES } from '../lib/options'
import { can, ROLE_HINT } from '../lib/permission'
import { useRole } from '../lib/useRole'
import { roleColor, RELATION_TYPES } from '../lib/relations'
import { pedigreeStats, pedigreeVerdict, arcOrder, type ArcEntry } from '../lib/pedigree'
import { ARC_SORTS, groupArcs, sortHint, type ArcGroupKey, type ArcSort } from '../lib/arcView'
import { characterSeen, unseenCharacters } from '../lib/characterTextIndex'
import { findFactionByName, strayFactionCharacters } from '../lib/factionMatch'
import { characterRefs, danglingTotal, deleteNoteOf, purgePlan } from '../lib/characterRefs'
import { sanitizeVolumeRow } from '../lib/volumes'
import { noteError } from '../lib/errorLog'
import { toast } from '../lib/toast'
import { CharacterReverseDialog } from '../components/CharacterReverseDialog'
import { buildCharacterListCsv, buildRelationsCsv } from '../lib/export/relations'
import { exportGraphPng, exportGraphSvg } from '../lib/export/graph'
import { downloadFile } from '../lib/export'
import { ConflictMatrix } from '../components/ConflictMatrix'
import { RelationTimeline } from '../components/RelationTimeline'

/**
 * 人物卡头部的「出场 7 章」徽章（B9 / C-P1-7）。
 * 以前人物页只反查「卷」不反查「章」：作者想知道「他在哪几章露脸」，得自己翻细纲。
 * 点开是章号清单，每条链到 /chapters?id= 那一章。
 */
function ChapterPeek({
  id,
  name,
  chapters,
}: {
  id: number
  name: string
  chapters: { id: number; index: number; title: string }[]
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  if (chapters.length === 0) {
    return (
      <span className="text-small text-ink-soft/70" title="章的「本章登场」里还没挂他（去细纲勾一下就有了）">
        未挂章
      </span>
    )
  }
  return (
    <span ref={box} className="relative inline-flex">
      <button
        type="button"
        data-testid={`nf-char-chapters-${id}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={(e) => {
          // 卡头名字那一下是「展开 / 收起」，别被这里抢走
          e.stopPropagation()
          setOpen((v) => !v)
        }}
        title={`点开看是哪 ${chapters.length} 章出场`}
        className="rounded-md border border-line px-1.5 py-0.5 text-small tabular-nums text-ink-soft transition-colors hover:border-brand/40 hover:text-brand"
      >
        出场 {chapters.length} 章
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={`${name || '这个人'}的出场章`}
          data-testid="nf-chapter-pop"
          className="absolute left-0 top-full z-30 mt-1 w-64 overflow-hidden rounded-lg border border-line bg-surface shadow-lg"
        >
          <div className="border-b border-line px-2.5 py-1.5 text-small text-ink-soft">
            章的「本章登场」里挂了他，点一条跳过去
          </div>
          <div className="max-h-56 overflow-auto py-1">
            {chapters.map((c) => (
              <Link
                key={c.id}
                to={`/chapters?id=${c.id}`}
                onClick={() => setOpen(false)}
                className="flex items-center gap-2 px-2.5 py-1 text-small text-ink-soft transition-colors hover:bg-paper-deep/60 hover:text-ink"
              >
                <span className="shrink-0 tabular-nums">第 {c.index} 章</span>
                {/* 章名就是「第 N 章」时别再抄一遍（前期标题常常还没起） */}
                {c.title.trim() && c.title.trim() !== `第${c.index}章` && <span className="truncate">{c.title}</span>}
              </Link>
            ))}
          </div>
        </div>
      )}
    </span>
  )
}

function CharacterInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  const t = now()
  const role = useRole()
  const canEdit = can(role, 'plan')
  const readOnly = !canEdit
  /**
   * 人物档案弹窗（0.1.83）：新建走「+ 加一个人物」，编辑走卡片底部「编辑档案」。
   * 弹窗里按主角 / 配角 / 小配角三档摆字段 —— 档位决定这一档要填几项。
   */
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingChar, setEditingChar] = useState<CharacterRow | null>(null)

  /** 点一个人只看他那一圈；图上的高亮和下面的关系列表共用这一个状态 */
  const [focusId, setFocusId] = useState<number | null>(null)
  /** 第35项：关系图降噪筛选 */
  const [graphTypes, setGraphTypes] = useState<string[]>([])
  const [isolatedOnly, setIsolatedOnly] = useState(false)
  /** 设定页「人物功能位」跳过来时带 ?focus=roles：把功能位那一块顶到眼前，而不是让人自己找 */
  const [params] = useSearchParams()
  const rolesSpot = useRef<HTMLDivElement>(null)
  const wantRoles = params.get('focus') === 'roles'
  // 细纲「本章设定清单」点人物跳过来的落点（第 10 批 #13）；跟图上高亮的 focusId 是两件事
  const deepId = params.get('id') ? Number(params.get('id')) : undefined
  useEffect(() => {
    if (!wantRoles) return
    rolesSpot.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [wantRoles])

  const characters = useLiveQuery(
    () => db.characters.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  const relations = useLiveQuery(
    () => db.relations.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  const volumesRaw = useLiveQuery(
    () => db.volumes.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  /** B1 / C-P0-1：本页第一次真的读正文 —— 以前「第几章出场」是手填的，页面从不看 chapters */
  const chapters = useLiveQuery(
    () => db.chapters.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  /** B2 / C-P0-2：阵营从自由文本改成「从势力表选」—— 页面必须知道势力表长什么样 */
  const factions = useLiveQuery(
    () => db.factions.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  const factionNames = useMemo(
    () => (factions ?? []).map((f) => (f.name ?? '').trim()).filter(Boolean),
    [factions],
  )
  /** 阵营选择器：势力名是选项，id 由 derive 顺带写进 factionId（改名级联靠它） */
  const fields = useMemo(() => {
    // 戏份档位插在姓名之前：先定「这个人要写多重」，再填名字
    const tierField: FieldDef = {
      key: 'tier',
      label: '戏份档位',
      type: 'select',
      options: [...CHAR_TIERS],
      group: '身份与挂靠',
    }
    const out: FieldDef[] = []
    for (const f of charFields) {
      if (f.key === 'name') out.push(tierField)
      out.push(f.key === 'faction' ? { ...f, options: factionNames } : f)
    }
    return out
  }, [factionNames])
  /** 名字填了但势力表里没有的人：卡片里已逐条黄字，这里给一条可扫的汇总 */
  const strayFactions = useMemo(
    () => strayFactionCharacters(characters ?? [], factions ?? []),
    [characters, factions],
  )
  const volumes = (volumesRaw ?? []).map(sanitizeVolumeRow)
  const chaptersAll = chapters ?? []
  const relationsAll = relations ?? []
  /** 导出文件名用作品名（拿不到就叫「未命名作品」，不挡导出） */
  const projectTitle = useLiveQuery(() => db.projects.get(projectId), [projectId])?.title ?? '未命名作品'
  /** 活着的人：所有「本卷 / 本章有几个人」的计数都只认这一集合（B3 / C-P0-3） */
  const aliveIds = useMemo(
    () => new Set((characters ?? []).map((c) => c.id).filter((x): x is number => x != null)),
    [characters],
  )
  const dangling = useMemo(
    () => danglingTotal(chaptersAll, volumes, aliveIds),
    [chaptersAll, volumes, aliveIds],
  )
  /** 人物 → 所属卷反查：卷卡挂了哪些人物，人物卡就回显哪些卷 */
  const charVolumes = useMemo(() => {
    const m = new Map<number, string[]>()
    for (const v of volumes) {
      for (const cid of Array.isArray(v.characterIds) ? v.characterIds : []) {
        const arr = m.get(Number(cid)) ?? []
        arr.push(`第 ${v.index} 卷`)
        m.set(Number(cid), arr)
      }
    }
    return m
  }, [volumes])
  /**
   * 人物 → 出场章反查（B9 / C-P1-7）：章卡「本章登场」里挂了他就算。
   * 和 charVolumes 同一个口径（挂靠表是章 / 卷，不是人物自己填的）—— 所以删人时要把挂靠摘干净，否则这里会虚高。
   */
  const charChapters = useMemo(() => {
    const m = new Map<number, { id: number; index: number; title: string }[]>()
    for (const ch of chaptersAll) {
      for (const cid of Array.isArray(ch.characterIds) ? ch.characterIds : []) {
        const arr = m.get(Number(cid)) ?? []
        if (ch.id != null) arr.push({ id: Number(ch.id), index: ch.index, title: ch.title ?? '' })
        m.set(Number(cid), arr)
      }
    }
    for (const arr of m.values()) arr.sort((a, b) => a.index - b.index)
    return m
  }, [chaptersAll])
  const ready = characters && relations

  const stats = useMemo(
    () => pedigreeStats(characters ?? [], relations ?? [], volumes.length),
    [characters, relations, volumes.length],
  )
  const verdict = useMemo(() => pedigreeVerdict(stats), [stats])
  /** 档位分布：每档有几个人、其中「这一档必填齐了」几个 —— 体检条那一行用它 */
  const tierStats = useMemo(() => tierSummary(characters ?? []), [characters])
  const linkedIds = useMemo(() => {
    const set = new Set<number>()
    ;(relations ?? []).forEach((r) => {
      set.add(r.fromId)
      set.add(r.toId)
    })
    return set
  }, [relations])

  const focusName = characters?.find((c) => c.id === focusId)?.name || '这个人'
  /** 每个人在正文里的首现 / 末现 / 次数 / 依据句（正名 + 别名，同一套引用口径） */
  const seen = useMemo(() => characterSeen(characters ?? [], chapters ?? []), [characters, chapters])
  const unseen = useMemo(() => unseenCharacters(characters ?? [], seen), [characters, seen])
  /** 实测优先：手填第 1 章、正文第 9 章才露面的，按第九位排 */
  const arcs = useMemo(() => arcOrder(characters ?? [], seen), [characters, seen])
  /** 第36项：每个角色最近一次关系推进章（弧线进度） */
  const lastRelChapter = useMemo(() => {
    const m = new Map<number, number>()
    ;(relations ?? []).forEach((r) => {
      if (r.sinceChapter == null) return
      ;[r.fromId, r.toId].forEach((id) => {
        m.set(id, Math.max(m.get(id) ?? 0, r.sinceChapter!))
      })
    })
    return m
  }, [relations])
  /** 弧线速览：分区（B8 / C-P1-5）+ 排序 */
  const [arcSort, setArcSort] = useState<ArcSort>('first')
  /** 用户亲手开合过的分区；没碰过的看人数自动定（> 10 人先收起 —— 那已经是名单，不是弧线） */
  const [arcOpen, setArcOpen] = useState<Partial<Record<ArcGroupKey, boolean>>>({})
  const arcGroups = useMemo(() => groupArcs(arcs, arcSort), [arcs, arcSort])
  /** 一张弧线卡（头部顺序见 C-P1-4） */
  const arcCard = (e: ArcEntry) => {
    const { char, firstChapter, plannedFirst, firstSeen, source, three } = e
    const lastCh = char.id != null ? lastRelChapter.get(char.id) : undefined
    const hit = char.id != null ? seen.get(char.id) : undefined
    const drift = firstSeen != null && plannedFirst != null && plannedFirst !== firstSeen
    return (
      <div key={char.id ?? `n${firstChapter ?? 'x'}`} data-testid="nf-arc-card" className="rounded-xl border border-line bg-paper/40 p-3">
        {/* C-P1-4：头部顺序固定 徽章 → 名字 → 功能位 → 三件套 → 区间 → 导出卡。
            以前导出按钮自己在最前面带 ml-auto、区间也带 ml-auto，两个抢边距，结果导出贴在最左 */}
        <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
          <Badge tone={source === 'text' ? 'brand' : 'warn'}>
            {source === 'text' ? `正文首现 第 ${firstSeen} 章` : source === 'plan' ? '正文未出现' : '正文未出现 · 未规划'}
          </Badge>
          {drift && (
            <span className="text-small text-warn-ink-soft" title="手填的计划章和正文实测不一致；排序按正文算">
              手填第 {plannedFirst} 章
            </span>
          )}
          {source === 'plan' && <span className="text-small text-ink-soft/85">计划第 {plannedFirst} 章</span>}
          {hit && (
            <span className="text-small tabular-nums text-ink-soft/85" title={hit.evidence || undefined}>
              正文 {hit.hitCount} 次
            </span>
          )}
          <span className="font-medium text-ink">{char.name || '未命名'}</span>
          <Badge>{char.role || '未定功能位'}</Badge>
          {three.filled < 3 && <span className="text-small text-warn-ink-soft">三件套缺 {3 - three.filled}</span>}
          <div className="ml-auto flex items-center gap-1.5">
            {firstChapter != null && (
              <span className="text-small tabular-nums text-ink-soft/85">
                {lastCh != null && lastCh > (firstChapter ?? 0)
                  ? `第 ${firstChapter}–${lastCh} 章 · 关系最晚推进到第 ${lastCh} 章`
                  : `第 ${firstChapter} 章起 · 关系尚未推进`}
              </span>
            )}
            <button
              type="button"
              data-testid="nf-card-person"
              title="导出这张人物卡（PNG，宣发可直接用）"
              onClick={() => {
                void exportCard(personCard('', char as unknown as Record<string, unknown>)).catch(() => {})
              }}
              className="rounded border border-line px-1.5 py-0.5 text-micro text-ink-soft hover:border-brand/40 hover:text-brand"
            >
              导出卡
            </button>
          </div>
        </div>
        <div className="grid gap-2 text-small grid-cols-3">
          <div>
            <div className="text-small text-ink-soft">目标</div>
            {/* C-P2-3：三列在 960 下每列只剩 ~280px，长句会被 GBK 硬切成半行。
                title 给全量、line-clamp-2 给眼睛（两行之后省略），点开展开仍然能读全文 */}
            <div className="text-ink-soft line-clamp-2 break-words" title={char.want || '还没写'}>
              {char.want || '—'}
            </div>
          </div>
          <div>
            <div className="text-small text-ink-soft">障碍</div>
            <div className="text-ink-soft line-clamp-2 break-words" title={char.obstacle || '还没写'}>
              {char.obstacle || '—'}
            </div>
          </div>
          <div>
            <div className="text-small text-ink-soft">弧线走向</div>
            <div className="text-ink-soft line-clamp-2 break-words" title={char.relationCurve || '还没写'}>
              {char.relationCurve || '—'}
            </div>
          </div>
        </div>
      </div>
    )
  }
  /** 点配额卡筛档案区（再点一次清掉）；和下拉是同一个 state */
  const [roleFilter, setRoleFilter] = useState('')
  /** 「三件套齐全 18/30」点一下：档案区只看没写全的那批（C-P1-11） */
  const [idFilter, setIdFilter] = useState<number[] | null>(null)
  /**
   * 档案区排序（B9 / C-P1-10）。手动 = 卡片右上角 ↑ ↓ 写进 characters.order；
   * 其余三种只是「临时看法」，不动库。
   */
  const [charSort, setCharSort] = useState<CharSort>('manual')
  /** 群像结构（矩阵 / 演进）用和档案区同一套顺序：换排序时两张表一起换，人不会跳位 */
  const matrixChars = useMemo(
    () => sortCharacters(characters ?? [], charSort, { seen }),
    [characters, charSort, seen],
  )
  /** 批量选择默认关：30 张卡常驻一列复选框是噪声，要删一批时再开 */
  const [bulkOn, setBulkOn] = useState(false)
  /** 「从正文反推人物」对话框（B10 / C-P1-8） */
  const [reverseOpen, setReverseOpen] = useState(false)
  /** 群像结构区两种看法（B11）：矩阵 / 演进 */
  const [groupView, setGroupView] = useState<'matrix' | 'timeline'>('matrix')
  /** 群像结构默认收起：页面上半部分已经够长，矩阵是想看时才看的东西 */
  const [groupOpen, setGroupOpen] = useState(false)
  /** 关系图那张 SVG：导出 PNG / SVG 直接从 DOM 拿（页面上只有一张） */
  const graphSvg = () => document.querySelector<SVGSVGElement>('svg[data-testid="nf-rel-graph"]')
  /** 导出关系表 CSV（B10 / C-P1-9）：名字解析不到的边留空，不报错 */
  const doExportRelations = () => {
    try {
      const rows = relationsAll
      const file = buildRelationsCsv(rows, (id) => characters?.find((c) => c.id === id)?.name ?? '', projectTitle)
      downloadFile(file)
      toast(`已导出 ${rows.length} 条关系`, 'ok')
    } catch (err) {
      noteError(err, 'relations-export')
      toast(err instanceof Error ? err.message : '导出失败，再试一次', 'error')
    }
  }
  /** 导出人物清单 CSV：14 个档案字段 + 实测三列 */
  const doExportChars = () => {
    try {
      const list = sortCharacters(characters ?? [], charSort, { seen })
      const measured = new Map(
        list.flatMap((c) =>
          c.id == null
            ? []
            : [
                [
                  Number(c.id),
                  {
                    firstSeen: seen.get(Number(c.id))?.firstSeen ?? null,
                    hitCount: seen.get(Number(c.id))?.hitCount ?? 0,
                    chapterCount: (charChapters.get(Number(c.id)) ?? []).length,
                  },
                ] as const,
              ],
        ),
      )
      downloadFile(buildCharacterListCsv(list, projectTitle, measured))
      toast(`已导出 ${list.length} 个人物（按当前排序）`, 'ok')
    } catch (err) {
      noteError(err, 'characters-export')
      toast(err instanceof Error ? err.message : '导出失败，再试一次', 'error')
    }
  }
  const doExportGraph = async (kind: 'png' | 'svg') => {
    const svg = graphSvg()
    if (!svg) {
      toast('关系图还没画出来，等一下再导', 'error')
      return
    }
    try {
      if (kind === 'png') await exportGraphPng(svg, projectTitle)
      else exportGraphSvg(svg, projectTitle)
      toast(`已导出关系图 ${kind.toUpperCase()}`, 'ok')
    } catch (err) {
      noteError(err, `relations-graph-${kind}`)
      toast(err instanceof Error ? err.message : '导出失败，再试一次', 'error')
    }
  }
  /** 「关系硬伤 N 处」点一下：关系区切到「只看硬伤」（C-P1-1 / C-P1-11） */
  const [relFilter, setRelFilter] = useState<RelFilter>('all')
  const relSpot = useRef<HTMLDivElement>(null)
  const archiveSpot = useRef<HTMLDivElement>(null)
  const pickRole = (role: string) => {
    const next = roleFilter === role ? '' : role
    setRoleFilter(next)
    setFocusId(null)
    if (!next) return
    // 档案区在下面两屏开外：点完得让人看见结果，不然还是「点了没反应」
    requestAnimationFrame(() => archiveSpot.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
  }
  /** 三件套：再点一次放开；点进来时清掉功能位筛选，免得两个筛叠加成「一个人都没有」 */
  const toggleThree = () => {
    if (idFilter) {
      setIdFilter(null)
      return
    }
    const ids = stats.threeMissing.map((c) => c.id).filter((x): x is number => x != null)
    if (ids.length === 0) return
    setRoleFilter('')
    setIdFilter(ids)
    setFocusId(null)
    requestAnimationFrame(() => archiveSpot.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
  }
  const jumpToIssues = () => {
    const next: RelFilter = relFilter === 'issue' ? 'all' : 'issue'
    setRelFilter(next)
    if (next === 'all') return
    setFocusId(null)
    requestAnimationFrame(() => relSpot.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
  }
  /**
   * 档案弹窗 / 卡片徽章 → 关系区（0.1.84）。
   * 只做「把他设成焦点 + 滚过去」。筛选要退回「全部」：停在「只看硬伤」时，
   * 他那些没出问题的关系会被筛掉，作者点进来反而看到空列表，会以为线丢了。
   */
  const gotoRelations = (id: number) => {
    setDialogOpen(false)
    if (relFilter !== 'all') setRelFilter('all')
    setFocusId(id)
    requestAnimationFrame(() => relSpot.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
  }
  /**
   * ↑ ↓ 换位（B9 / C-P1-10）。第一次点的时候大多数人还没有 order：
   * 先把「现在看到的顺序」整体夯实成 1..N，再交换这两个 —— 否则只交换两个值，
   * 剩下的人依旧落在 createdAt 那一段，按钮看着像没反应。
   */
  const moveChar = async (id: number, dir: -1 | 1) => {
    if (readOnly) return
    const rows = await db.characters.where('projectId').equals(projectId).toArray()
    const plan = manualOrder(rows, { seen })
    const at = plan.findIndex((p) => p.id === Number(id))
    const to = at + dir
    if (at < 0 || to < 0 || to >= plan.length) return
    const a = plan[at]
    const b = plan[to]
    plan[at] = { id: a.id, order: b.order }
    plan[to] = { id: b.id, order: a.order }
    const before = new Map(rows.map((r) => [Number(r.id), typeof r.order === 'number' ? r.order : null]))
    try {
      await db.transaction('rw', db.characters, async () => {
        for (const p of plan) {
          if (before.get(p.id) === p.order) continue
          await db.characters.update(p.id, { order: p.order, updatedAt: Date.now() } as never)
        }
      })
    } catch (err) {
      noteError(err, 'character-move')
      toast('顺序没写进本机；再试一次', 'error')
    }
  }
  const mainRole = stats.roles.find((r) => r.role === '主角')
  const foeRoles = stats.roles.filter((r) => r.role === '主要对手' || r.role === '终极对手')
  /**
   * 分区跳转（C-P2-9）。href 保底（读屏能念、右键能复制），但点击必须自己接管：
   * 这站的地址就是 `#/characters`，真让浏览器跳到 `#nf-sec-archive` 等于把路由改成一条不存在的路径。
   * 所以 preventDefault + scroll + focus(tabindex=-1)：键盘和读屏照常「跳过去并落在那一区」。
   */
  const jumpTo = (id: string) => (e: { preventDefault: () => void }) => {
    e.preventDefault()
    const el = document.getElementById(id)
    if (!el) return
    el.setAttribute('tabindex', '-1')
    el.scrollIntoView({ block: 'start' })
    ;(el as HTMLElement).focus({ preventScroll: true })
  }

  return (
    <div className="space-y-4">
      <PageHeader
        step="❖"
        title="人物谱系"
        desc="谁和谁是什么关系，一眼看清；一条线都没有的那个人，就是写到后半程会被你忘掉的人。人物档案也在这页，设定里不再重复一份。"
      />

      {/* 分区级 skip link（C-P2-9）：这页有 645 个 Tab 停靠点，键盘用户以前只能一路 Tab 过去。
          和壳层「跳到主要内容」同一套：平时 sr-only 不占版面（960 下这一行会顶掉弧线速览的门槛），
          键盘一 Tab 进来就浮出来 */}
      <nav
        aria-label="本页分区"
        data-testid="nf-skip"
        className="sr-only focus-within:not-sr-only focus-within:flex focus-within:flex-wrap focus-within:items-center focus-within:gap-3 focus-within:rounded-lg focus-within:border focus-within:border-line focus-within:bg-surface focus-within:px-3 focus-within:py-2 focus-within:text-small focus-within:shadow-[var(--elev-3)]"
      >
        <a
          href="#nf-sec-graph"
          onClick={jumpTo('nf-sec-graph')}
          className="-mx-1 rounded px-1 text-ink-soft underline decoration-line underline-offset-2 transition-colors hover:text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          跳到关系图
        </a>
        <a
          href="#nf-sec-archive"
          data-testid="nf-skip-archive"
          onClick={jumpTo('nf-sec-archive')}
          className="-mx-1 rounded px-1 text-ink-soft underline decoration-line underline-offset-2 transition-colors hover:text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          跳到人物档案（{stats.total} 人）
        </a>
        <a
          href="#nf-sec-relations"
          onClick={jumpTo('nf-sec-relations')}
          className="-mx-1 rounded px-1 text-ink-soft underline decoration-line underline-offset-2 transition-colors hover:text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          跳到关系区
        </a>
      </nav>

      {readOnly && (        <div role="status" className="rounded-xl border border-warn-line bg-warn-bg px-4 py-2.5 text-small leading-relaxed text-warn-ink">
          当前身份「{role}」只能查看：能看、能导出，不能改人物和关系。输入框已锁定，新增 / 删除 / 保存都在写库前再拦一次。
          {ROLE_HINT[role]} 要改内容，去设置里把本机身份切回「作者」。
        </div>
      )}

      {/* 体检条：四个数 + 一句结论 + 功能位配额，一屏之内说完这一页的问题 */}
      <div
        ref={rolesSpot}
        className={`rounded-2xl border bg-surface px-4 py-3 shadow-[var(--shadow-stat)] ${
          wantRoles ? 'border-brand/45 ring-1 ring-brand/15' : 'border-line/80'
        }`}
      >
        {wantRoles && (
          <p className="mb-1.5 text-small leading-relaxed text-brand">
            从设定页「人物功能位」跳过来的：缺的那个功能位在下面配额里标黄，补人就在本页加。
          </p>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-small text-ink-soft">
          <span>
            人物 <b className="font-semibold tabular-nums text-ink">{stats.total}</b>
          </span>
          <span>
            有连线的{' '}
            <b className={`font-semibold tabular-nums ${stats.linked < stats.total ? 'text-warn-ink-soft' : 'text-ink'}`}>
              {stats.linked}
            </b>
            /{stats.total}
          </span>
          <button
            type="button"
            aria-pressed={idFilter != null}
            disabled={stats.threeMissing.length === 0}
            onClick={toggleThree}
            title={
              stats.threeMissing.length
                ? '点一下：档案区只看三件套没写全的人（再点一次放开）'
                : '这页的人都写全了三件套'
            }
            className={`-mx-1 rounded px-1 text-small transition-colors ${
              idFilter
                ? 'bg-brand/10 text-brand'
                : stats.threeMissing.length
                  ? 'hover:bg-paper-deep'
                  : 'cursor-default'
            }`}
          >
            三件套齐全{' '}
            <b className={`font-semibold tabular-nums ${stats.threeDone < stats.total ? 'text-warn-ink-soft' : 'text-ink'}`}>
              {stats.threeDone}
            </b>
            /{stats.total}
          </button>
          <span>
            功能位{' '}
            <b className={`font-semibold tabular-nums ${stats.rolesOk < stats.roles.length ? 'text-warn-ink-soft' : 'text-ink'}`}>
              {stats.rolesOk}
            </b>
            /{stats.roles.length}
          </span>
          <span
            className="flex flex-wrap items-center gap-1"
            data-testid="nf-tiers"
            title="戏份档位决定每档要填几项：主角 6 / 配角 4 / 小配角 3（分子是这一档必填齐了的人数）"
          >
            <span className="text-ink-soft/70">档位</span>
            {tierStats.map((x) => (
              <span
                key={x.tier}
                className={x.count > 0 && x.done < x.count ? 'text-warn-ink-soft' : 'text-ink-soft/85'}
              >
                {x.tier}
                <b className="ml-0.5 font-semibold tabular-nums">
                  {x.done}/{x.count}
                </b>
              </span>
            ))}
          </span>
          {stats.hubs.length > 0 && (
            <span className="flex flex-wrap items-center gap-1" data-testid="nf-hubs">
              <span className="text-ink-soft/70">枢纽</span>
              {stats.hubs.map((h, i) => {
                const on = focusId === h.id
                return (
                  <button
                    key={h.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setFocusId((cur) => (cur === h.id ? null : h.id))}
                    title={
                      i === 0
                        ? `关系最多的人：${h.count} 条。点一下只看他的关系`
                        : `${h.count} 条关系（第 ${i + 1} 多）。点一下只看他的关系`
                    }
                    className={`-mx-0.5 rounded px-1 transition-colors ${
                      on ? 'bg-brand/10 font-medium text-brand' : 'text-ink-soft/85 hover:bg-paper-deep'
                    }`}
                  >
                    {h.name}
                    <b className="ml-0.5 font-semibold tabular-nums text-ink-soft">{h.count}</b>
                    {i < stats.hubs.length - 1 && <span className="text-ink-soft/40">·</span>}
                  </button>
                )
              })}
            </span>
          )}
          {stats.total > 0 && (
            <span
              className={unseen.length ? 'text-warn-ink-soft' : 'text-ink-soft/85'}
              title="按正文逐章检索姓名与别名算出来的：这些人一次都没在正文里露面（手填的章号不算）"
            >
              正文未出现 <b className="font-semibold tabular-nums">{unseen.length}</b>
            </span>
          )}
          {dangling > 0 && (
            <span
              className="text-danger-ink/85"
              title="章节或卷的出场名单里存着已删人物的 id：数字会虚高（「本卷 5 个人」里其实有一个已经不在了）。删人之后会自动清，这里的是历史遗留"
            >
              失效挂靠 <b className="font-semibold tabular-nums">{dangling}</b>
            </span>
          )}
          {strayFactions.length > 0 && (
            <span
              className="text-danger-ink/85"
              title="人物档案的「阵营」写了势力表里没有的名字：势力页按名字反查成员会漏掉他们，改名为「从势力表选」即可"
            >
              阵营对不上 <b className="font-semibold tabular-nums">{strayFactions.length}</b>
            </span>
          )}
          {stats.issues.length > 0 && (
            <button
              type="button"
              aria-pressed={relFilter === 'issue'}
              onClick={jumpToIssues}
              title="点一下：关系区只看这几条有硬伤的（再点一次放开）"
              className={`-mx-1 rounded px-1 text-small text-danger-ink/85 transition-colors hover:bg-danger-bg ${
                relFilter === 'issue' ? 'bg-danger-bg font-medium' : ''
              }`}
            >
              关系硬伤 {stats.issues.length} 处
            </button>
          )}
        </div>
        <p className="mt-1.5 text-small leading-relaxed text-ink-soft">{verdict}</p>
        {/* 第36项：功能位配额改小卡片，一眼看出每个位现有 / 要多少 / 补没补 */}
        {/* 6 列在 1280 下每张只剩 155px，「每卷 1 个 · 1 卷」被拆两行、卡高也不齐；
            改成 3 列起步、1200 以上 4 列，宁可两行也不挤成窄长条 */}
        <div data-testid="nf-quota" className="mt-2.5 grid gap-1.5 grid-cols-3 min-[1200px]:grid-cols-4">
          {stats.roles.map((r) => {
            const over = r.count > r.max
            return (
              <button
                key={r.role}
                type="button"
                onClick={() => pickRole(r.role)}
                aria-pressed={roleFilter === r.role}
                title={`${r.role}：现有 ${r.count} 人，配额 ${r.label}${over ? '（超了）' : ''} · 点一下只看这个功能位`}
                className={`rounded-lg border px-2 py-1.5 text-left transition-colors ${
                  roleFilter === r.role
                    ? 'border-brand ring-1 ring-brand/20 bg-brand/5'
                    : r.ok
                      ? 'border-line bg-surface hover:border-brand/35'
                      : 'border-warn-line-strong bg-warn-bg hover:border-warn-line-strong'
                }`}
              >
                <div className="flex items-center gap-1 text-small">
                  <i className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: roleColor(r.role) }} />
                  <span className="truncate font-medium text-ink">{r.role}</span>
                </div>
                <div className="mt-0.5 flex items-baseline gap-1 tabular-nums">
                  <b className={`text-h2 font-semibold ${r.ok ? 'text-ink' : 'text-warn-ink-soft'}`}>{r.count}</b>
                  <span className="text-small text-ink-soft/85">/ 要 {r.label}</span>
                </div>
                {!r.ok && <div className="text-small text-warn-ink-soft">{over ? '超了' : '还缺'}</div>}
              </button>
            )
          })}
        </div>
      </div>

      <Section
        id="nf-sec-graph"
        className="scroll-mt-4"
        title="关系图"
        desc="圆形布局是固定的：每次打开谁都在原位，才记得住。灰虚线的圆点是一条关系都没有的人。悬停或点人，只留他那一圈；虚线是对立 / 竞争，实线是其余，箭头表示有方向。"
        actions={
          characters && characters.length > 0 && relationsAll.length > 0 ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="nf-graph-png"
                onClick={() => void doExportGraph('png')}
                title="导出当前这张图（2 倍图、白底，贴进文档直接用）"
                className="rounded-md border border-line px-2 py-0.5 text-small text-ink-soft transition-colors hover:border-brand/40 hover:text-brand"
              >
                导出 PNG
              </button>
              <button
                type="button"
                data-testid="nf-graph-svg"
                onClick={() => void doExportGraph('svg')}
                title="导出 SVG（矢量放大不糊；颜色按当前主题固化成真值）"
                className="rounded-md border border-line px-2 py-0.5 text-small text-ink-soft transition-colors hover:border-brand/40 hover:text-brand"
              >
                SVG
              </button>
            </div>
          ) : undefined
        }
      >
        {ready && characters.length === 0 ? (
          // 0 人时空态短路（C-P2-7）：以前这里画一个 340px 的空圆环，占满一屏却什么也没说
          <div
            data-testid="nf-graph-empty"
            className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-line bg-paper/40 px-4 py-3 text-small text-ink-soft"
          >
            <span className="min-w-0 flex-1 leading-relaxed">
              还没有人物，关系图先空着。先在下面的「人物档案」加 2–3 个人（主角 + 对手 + 一个助力者），这里立刻长出第一张网。
            </span>
            <a
              href="#nf-sec-archive"
              onClick={jumpTo('nf-sec-archive')}
              className="shrink-0 rounded-md border border-line px-2 py-1 text-small text-ink-soft transition-colors hover:border-brand/40 hover:text-brand"
            >
              去加人
            </a>
          </div>
        ) : ready ? (
          <RelationGraph
            characters={characters}
            relations={relations}
            width={760}
            height={340}
            focus={focusId}
            onFocus={(id) => setFocusId((cur) => (cur === id ? null : id))}
            relationTypes={graphTypes.length ? graphTypes : null}
            isolatedOnly={isolatedOnly}
          />
        ) : (
          <div className="h-[340px] animate-pulse rounded-xl bg-paper-deep" />
        )}

        {/* 第35项：图降噪筛选 —— 按关系类型、只看孤立节点 */}
        {ready && relations.length > 0 && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 rounded-lg border border-line bg-paper/50 px-2.5 py-1.5">
            <span className="text-small text-ink-soft/85">图上只看</span>
            <button
              type="button"
              aria-pressed={graphTypes.length === 0 && !isolatedOnly}
              onClick={() => { setGraphTypes([]); setIsolatedOnly(false) }}
              className={`rounded-md border px-2 py-0.5 text-small transition-colors ${
                graphTypes.length === 0 && !isolatedOnly
                  ? 'border-brand/40 bg-brand/10 text-brand'
                  : 'border-line text-ink-soft hover:text-ink'
              }`}
            >
              全部
            </button>
            {RELATION_TYPES.filter((t) => relations.some((r) => r.type === t)).map((t) => {
              const on = graphTypes.includes(t)
              return (
                <button
                  key={t}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    setIsolatedOnly(false)
                    setGraphTypes((cur) => (on ? cur.filter((x) => x !== t) : [...cur, t]))
                  }}
                  className={`rounded-md border px-2 py-0.5 text-small transition-colors ${
                    on ? 'border-brand/40 bg-brand/10 text-brand' : 'border-line text-ink-soft hover:text-ink'
                  }`}
                >
                  {t}
                </button>
              )
            })}
            <span className="h-3 w-px bg-line" />
            <button
              type="button"
              aria-pressed={isolatedOnly}
              onClick={() => { setIsolatedOnly((v) => !v); setGraphTypes([]) }}
              className={`rounded-md border px-2 py-0.5 text-small transition-colors ${
                isolatedOnly
                  ? 'border-warn-line-strong bg-warn-bg text-warn-ink-soft'
                  : 'border-line text-ink-soft hover:text-ink'
              }`}
              title="只画一条关系都没有的人"
            >
              只看孤立
            </button>
          </div>
        )}

        {ready && characters.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="mr-0.5 text-small text-ink-soft/85">点一个人</span>
            {characters.map((c) => {
              const on = focusId === c.id
              const solo = c.id != null && !linkedIds.has(c.id)
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setFocusId(on ? null : (c.id ?? null))}
                  aria-pressed={on}
                  className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-small transition-[color,background-color,border-color] ${
                    on
                      ? 'border-brand/40 bg-brand/10 font-medium text-brand'
                      : solo
                        ? 'border-dashed border-warn-line-strong text-warn-ink-soft hover:bg-warn-bg'
                        : 'border-line text-ink-soft hover:bg-surface hover:text-ink'
                  }`}
                >
                  <i className="h-1.5 w-1.5 rounded-full" style={{ background: roleColor(c.role) }} />
                  {c.name || '未命名'}
                  {solo && <span className="opacity-70">· 无线</span>}
                </button>
              )
            })}
            {focusId != null && (
              <Btn size="xs" variant="ghost" onClick={() => setFocusId(null)}>
                看全部
              </Btn>
            )}
          </div>
        )}
      </Section>

      <Section
        title="群像结构"
        desc={
          groupOpen
            ? '同一批人两种看法：矩阵看「谁和谁从没同框」，演进看「关系在哪一章长出来」。都只读，改还是去下面的关系区。'
            : '点「展开」：矩阵看谁和谁从没同框，演进看关系在哪一章长出来。'
        }
        actions={
          <div className="flex items-center gap-1.5">
            {groupOpen && (
            <button
              type="button"
              data-testid="nf-groupview-matrix"
              aria-pressed={groupView === 'matrix'}
              onClick={() => setGroupView('matrix')}
              className={`rounded-md border px-2 py-0.5 text-small transition-colors ${
                groupView === 'matrix' ? 'border-brand/40 bg-brand/10 text-brand' : 'border-line text-ink-soft hover:text-ink'
              }`}
            >
              冲突矩阵
            </button>
            )}
            {groupOpen && (
            <button
              type="button"
              data-testid="nf-groupview-timeline"
              aria-pressed={groupView === 'timeline'}
              onClick={() => setGroupView('timeline')}
              className={`rounded-md border px-2 py-0.5 text-small transition-colors ${
                groupView === 'timeline' ? 'border-brand/40 bg-brand/10 text-brand' : 'border-line text-ink-soft hover:text-ink'
              }`}
            >
              关系演进
            </button>
            )}
            <button
              type="button"
              data-testid="nf-group-open"
              aria-expanded={groupOpen}
              onClick={() => setGroupOpen((v) => !v)}
              className="rounded-md border border-line px-2 py-0.5 text-small text-ink-soft transition-colors hover:border-brand/40 hover:text-brand"
            >
              {groupOpen ? '收起' : '展开'}
            </button>
          </div>
        }
      >
        {!groupOpen ? null : groupView === 'matrix' ? (
          <ConflictMatrix
            characters={matrixChars}
            relations={relationsAll}
            chapterTotal={(chapters ?? []).length}
            roleColor={roleColor}
          />
        ) : (
          <RelationTimeline characters={matrixChars} relations={relationsAll} chapterTotal={(chapters ?? []).length} />
        )}
      </Section>

      <div ref={relSpot} id="nf-sec-relations" className="scroll-mt-4">
      <Section
        title="关系"
        desc={
          <>
            同两个人可以先盟友后对立，各记一条；连出来的边会立刻画进上面的图。
            {stats.noChapter > 0 && (
              <span className="text-ink-soft/85"> 还有 {stats.noChapter} 条没记建立章，图上只看得出类型。</span>
            )}
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {focusId != null && (
              <span className="text-small text-ink-soft">
                只看 <b className="font-medium text-ink">{focusName}</b> 的关系
              </span>
            )}
            {relationsAll.length > 0 && (
              <button
                type="button"
                data-testid="nf-relations-csv"
                onClick={doExportRelations}
                title="列：从 / 到 / 关系类型 / 建立章 / 备注（Excel 双击开）"
                className="rounded-md border border-line px-2 py-0.5 text-small text-ink-soft transition-colors hover:border-brand/40 hover:text-brand"
              >
                导出关系表 CSV
              </button>
            )}
          </div>
        }
      >
        {ready ? (
          <RelationEditor
            projectId={projectId}
            characters={characters}
            focusId={focusId}
            readOnly={readOnly}
            issues={stats.issues}
            filter={relFilter}
            onFilterChange={setRelFilter}
            chapterCount={chapters?.length ?? 0}
            onFixed={() => setFocusId((cur) => cur)}
          />
        ) : (
          <div className="h-24 animate-pulse rounded-xl bg-paper-deep" />
        )}
      </Section>
      </div>

      <Section
        title="弧线速览"
        desc="先按来源分区，再在分区里换排序：正文已经露面的、只填了计划章的、两样都没有的。正文才是事实，手填章号只当计划看。"
        actions={
          arcs.length > 0 ? (
            <div className="flex items-center gap-1.5">
              <span className="text-small text-ink-soft/85">排序</span>
              <Select compact aria-label="弧线排序" value={arcSort} onChange={(e) => setArcSort(e.target.value as ArcSort)}>
                {ARC_SORTS.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </Select>
            </div>
          ) : undefined
        }
      >
        {arcs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-small text-ink-soft">
            还没有人物。先在下面建档，这里会按出场章排成一条弧线。
          </div>
        ) : (
          <div className="space-y-3">
            <div className="text-small text-ink-soft/85" data-testid="nf-arc-sorthint">
              {sortHint(arcSort)}
            </div>
            {arcGroups.map((g) => {
              const closed = !(arcOpen[g.key] ?? g.items.length <= 10)
              return (
                <div key={g.key} data-testid={`nf-arc-group-${g.key}`} className="rounded-xl border border-line/70">
                  <button
                    type="button"
                    aria-expanded={!closed}
                    onClick={() => setArcOpen((cur) => ({ ...cur, [g.key]: closed }))}
                    className="flex w-full items-center gap-1.5 px-3 py-2 text-left transition-colors hover:bg-paper/60"
                    title={g.desc}
                  >
                    <span className="w-3 text-small text-ink-soft">{closed ? '▸' : '▾'}</span>
                    <span className="font-medium text-ink">{g.label}</span>
                    <b className="tabular-nums text-ink">{g.items.length}</b>
                    <span className="text-small text-ink-soft/85">人</span>
                    <span className="ml-auto hidden truncate text-small text-ink-soft/85 min-[1000px]:block">{g.desc}</span>
                  </button>
                  {!closed && <div className="space-y-2 px-2 pb-2">{g.items.map(arcCard)}</div>}
                </div>
              )
            })}
          </div>
        )}
      </Section>
      <div ref={archiveSpot} id="nf-sec-archive" className="scroll-mt-4">
      <Section
        title="人物档案"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Select
              compact
              aria-label="档案排序"
              value={charSort}
              onChange={(e) => setCharSort(e.target.value as CharSort)}
              title={CHAR_SORTS.find((x) => x.key === charSort)?.hint}
            >
              {CHAR_SORTS.map((x) => (
                <option key={x.key} value={x.key}>
                  按{x.label}
                </option>
              ))}
            </Select>
            <button
              type="button"
              aria-pressed={bulkOn}
              onClick={() => setBulkOn((v) => !v)}
              className={`inline-flex items-center rounded-lg border px-2 py-1 text-small transition-colors ${
                bulkOn
                  ? 'border-brand/40 bg-brand/10 text-brand'
                  : 'border-line text-ink-soft hover:border-ink-soft/35 hover:text-ink'
              }`}
            >
              批量选择
            </button>
            <button
              type="button"
              data-testid="nf-char-reverse-open"
              onClick={() => setReverseOpen(true)}
              title="扫正文里出现的人名，把没建档的挑出来"
              className="inline-flex items-center rounded-lg border border-line px-2 py-1 text-small text-ink-soft transition-colors hover:border-brand/40 hover:text-brand"
            >
              从正文反推
            </button>
            <button
              type="button"
              data-testid="nf-chars-csv"
              onClick={doExportChars}
              title="14 个档案字段 + 正文首现 / 次数 / 出场章数"
              className="inline-flex items-center rounded-lg border border-line px-2 py-1 text-small text-ink-soft transition-colors hover:border-brand/40 hover:text-brand"
            >
              导出清单 CSV
            </button>
          </div>
        }
        desc={
          <>
            每人真正的三项：想要什么、阻碍是什么、和主角的关系变化曲线。这三项写不出，这个人物就是废的。
            {stats.threeMissing.length > 0 && (
              <span className="text-warn-ink-soft">
                {' '}
                还差 {stats.threeMissing.length} 人：
                {stats.threeMissing
                  .slice(0, 4)
                  .map((c) => c.name || '未命名')
                  .join('、')}
                {stats.threeMissing.length > 4 ? ' 等' : ''}
              </span>
            )}
          </>
        }
      >
        {/* 只看三件套不齐：体检条那枚数字点进来的，必须有明显的「在看什么、怎么出去」 */}
        {idFilter && (
          <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-warn-line bg-warn-bg px-2.5 py-1.5 text-small text-warn-ink-soft">
            <span>
              只看三件套没写全的 <b className="font-semibold tabular-nums">{idFilter.length}</b> 人（全页 {stats.total} 人）
            </span>
            <button
              type="button"
              onClick={() => setIdFilter(null)}
              className="ml-auto rounded-md border border-warn-line-strong bg-surface px-1.5 py-0.5 transition-colors hover:bg-warn-bg-strong"
            >
              看清全部
            </button>
          </div>
        )}
        {/* 吸顶功能位索引（C-P0-6 第 5 条）：人在第 20 张卡时，不用滚回页面顶上点配额卡。
            和体检条那六张卡是同一个 roleFilter，点哪个都算数 */}
        <div
          data-testid="nf-role-index"
          className="sticky top-0 z-10 -mt-1 mb-2 flex flex-wrap items-center gap-1.5 rounded-lg border border-line bg-surface/95 px-2 py-1.5 backdrop-blur"
        >
          <span className="text-small text-ink-soft/85">功能位</span>
          {stats.roles.map((r) => {
            const on = roleFilter === r.role
            return (
              <button
                key={r.role}
                type="button"
                aria-pressed={on}
                onClick={() => pickRole(r.role)}
                title={`${r.role}：${r.count} 人 / 要 ${r.label}`}
                className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-small transition-colors ${
                  on
                    ? 'border-brand/45 bg-brand/10 text-brand'
                    : r.ok
                      ? 'border-line text-ink-soft hover:text-ink'
                      : 'border-warn-line-strong bg-warn-bg text-warn-ink-soft'
                }`}
              >
                {r.role}
                <b className="tabular-nums font-medium">{r.count}</b>
              </button>
            )
          })}
          {roleFilter && (
            <button
              type="button"
              onClick={() => setRoleFilter('')}
              className="ml-auto rounded-md border border-line px-1.5 py-0.5 text-small text-ink-soft transition-colors hover:text-ink"
            >
              看清全部
            </button>
          )}
        </div>

        <EntityList
          table={db.characters}
          defaultCollapsed
          projectId={projectId}
          fields={fields}
          deleteNote={(row) =>
            deleteNoteOf(
              characterRefs(row.id!, chaptersAll, volumes),
              relationsAll.filter((r) => r.fromId === row.id || r.toId === row.id).length,
            )
          }
          afterDelete={async (row) => {
            const id = row.id
            if (id == null) return
            // 进回收站之后：把章节 / 卷里的他摘掉，把关系线删掉 ——
            // 留着只会让「本卷 N 人」虚高、关系图出现 ghost 点
            const nextAlive = new Set([...aliveIds].filter((x) => x !== id))
            // 章与卷分两次算：两张表的 id 各自从 1 开始，混在一起会写错表
            const chPlan = purgePlan(chaptersAll, [], nextAlive)
            const volPlan = purgePlan([], volumes, nextAlive)
            await db.transaction('rw', db.chapters, db.volumes, db.relations, async () => {
              for (const r of chPlan) {
                await db.chapters.update(r.id!, { characterIds: r.characterIds, updatedAt: Date.now() } as never)
              }
              for (const r of volPlan) {
                await db.volumes.update(r.id!, { characterIds: r.characterIds, updatedAt: Date.now() } as never)
              }
              const rels = await db.relations.where('projectId').equals(projectId).toArray()
              for (const r of rels) {
                if (r.fromId === id || r.toId === id) await db.relations.delete(r.id!)
              }
            })
          }}
          derive={(key, value) => {
            if (key !== 'faction') return
            // 选了势力名就同时写 id；清空则两边一起清，别留一个指向旧势力的 id
            const hit = findFactionByName(factions ?? [], String(value ?? ''))
            return { factionId: hit?.id }
          }}
          insertable={['textarea']}
          rowAside={(_draft, _patch, field) => (
            <div className="px-4 pb-3">
              <RowMaterial projectId={projectId} readOnly={readOnly} target={field} />
            </div>
          )}
          titleKey="name"
          addLabel="加一个人物"
          makeDefault={() => ({
            projectId,
            name: '',
            aliases: [],
            role: '助力者',
            appearance: '',
            personality: '',
            want: '',
            obstacle: '',
            background: '',
            relationCurve: '',
            catchphrase: '',
            keepsake: '',
            faction: '',
            arc: '',
            firstChapter: null,
            createdAt: t,
            updatedAt: t,
          })}
          searchable
          cardId={(r) => `nf-char-${r.id}`}
          focusId={deepId}
          filter={{ key: 'role', label: '功能位', options: CHARACTER_ROLES }}
          filterValue={roleFilter}
          onFilterChange={setRoleFilter}
          // 手动排序时交给组件自己按 order 排；其余三种在这里算（不动库）
          sortRows={charSort === 'manual' ? undefined : (rs) => sortCharacters(rs, charSort, { seen })}
          onReorder={charSort === 'manual' && !readOnly ? moveChar : undefined}
          bulk={bulkOn}
          bulkExtra={(picked) =>
            picked.length > 0 ? (
              <button
                type="button"
                data-testid="nf-bulk-cards"
                title="勾中的这些人拼成一张竖长图（2 倍图），发给美工 / 贴进文档都是一张"
                onClick={() => {
                  const cards = picked.map((p) =>
                    personCard(projectTitle, p as unknown as Record<string, unknown>),
                  )
                  void exportCardSheet(cards)
                    .then(() => toast(`已导出 ${cards.length} 张卡，拼成一张长图`, 'ok'))
                    .catch((err) => {
                      noteError(err, 'card-sheet')
                      toast(err instanceof Error ? err.message : '导出失败，再试一次', 'error')
                    })
                }}
                className="inline-flex h-11 items-center rounded-md border border-line px-3 text-small text-ink-soft transition-colors hover:border-brand/40 hover:text-brand"
              >
                导出 {picked.length} 张卡（长图）
              </button>
            ) : null
          }
          idFilter={idFilter}
          collapsible
          readOnly={readOnly}
          onAddClick={() => {
            setEditingChar(null)
            setDialogOpen(true)
          }}
          badge={(d) => (
            <span className="inline-flex items-center gap-1.5">
              {(() => {
                const t = inferTier(d)
                const left = missingMust(d as unknown as Record<string, unknown>, t).length
                return (
                  <button
                    type="button"
                    data-testid="nf-char-tier"
                    title={`戏份档位「${t}档」：这一档必填 ${TIER_DEFS[t].must.length} 项${left ? `，还差 ${left} 项` : '，已齐'}。点一下打开档案弹窗`}
                    onClick={() => {
                      setEditingChar(d as unknown as CharacterRow)
                      setDialogOpen(true)
                    }}
                    className="rounded transition-opacity hover:opacity-75"
                  >
                    <Badge tone={t === '主角' ? 'brand' : undefined}>
                      {t}档
                      {left ? ` · 缺 ${left} 项` : ''}
                    </Badge>
                  </button>
                )
              })()}
              <Badge>{d.role || '未定功能位'}</Badge>
              {d.id != null &&
                (() => {
                  const n = relationsAll.filter((r) => r.fromId === d.id || r.toId === d.id).length
                  return n === 0 ? (
                    <span className="text-small text-ink-soft/80" title="一条关系都没有：谱系图上他是灰点">
                      无关系
                    </span>
                  ) : (
                    <button
                      type="button"
                      data-testid="nf-char-links"
                      title={`这个人身上 ${n} 条关系：点一下滚到关系区，只看他`}
                      onClick={() => gotoRelations(Number(d.id))}
                      className="rounded text-small tabular-nums text-ink-soft transition-colors hover:text-brand"
                    >
                      关系 {n}
                    </button>
                  )
                })()}
              {d.id != null &&
                (seen.get(Number(d.id)) ? (
                  <span
                    className="text-small tabular-nums text-ink-soft/85"
                    title={`正文共出现 ${seen.get(Number(d.id))!.hitCount} 次，首现第 ${seen.get(Number(d.id))!.firstSeen} 章`}
                  >
                    正文 {seen.get(Number(d.id))!.hitCount} 次
                  </span>
                ) : (
                  <span className="text-small text-warn-ink-soft" title="正文里还没检索到这个名字或它的别名">
                    正文未出现
                  </span>
                ))}
              {d.id != null && (
                <ChapterPeek
                  id={Number(d.id)}
                  name={d.name}
                  chapters={charChapters.get(Number(d.id)) ?? []}
                />
              )}
              {(charVolumes.get(Number(d.id)) ?? []).map((label) => (
                <Badge key={label} tone="brand">{label}</Badge>
              ))}
              {!(d.want ?? '').trim() || !(d.obstacle ?? '').trim() || !(d.relationCurve ?? '').trim() ? (
                <span className="text-small text-warn-ink-soft">三件套没齐</span>
              ) : null}
            </span>
          )}
          empty="先建功能位，再写小传：主角 1 / 每卷主要对手 1 / 终极对手 1 / 助力者 2–3 / 情感线 1–2 / 对照组 1–2。"
        />
      </Section>
      </div>

      {reverseOpen && <CharacterReverseDialog projectId={projectId} onClose={() => setReverseOpen(false)} />}
      {dialogOpen && (
        <CharacterDialog
          projectId={projectId}
          characters={characters ?? []}
          relations={relationsAll}
          factionNames={factionNames}
          initial={editingChar}
          readOnly={readOnly}
          onClose={() => {
            setDialogOpen(false)
            setEditingChar(null)
          }}
          onSaved={(row) => {
            setEditingChar(null)
            if (row.id != null) setFocusId(Number(row.id))
          }}
          onGotoRelations={gotoRelations}
        />
      )}

      <NextStepBar
        step="❖ 人物谱系"
        to="/foreshadows"
        nextLabel="✦ 伏笔簿"
        items={[
          { label: '主角 1 个', ok: mainRole?.ok === true },
          { label: '对手两档都有', ok: foeRoles.every((r) => r.ok) },
          { label: '三件套写全', ok: stats.total > 0 && stats.threeMissing.length === 0 },
          { label: '没有孤岛人物', ok: stats.total > 0 && stats.isolated.length === 0 },
        ]}
      />
    </div>
  )
}

export function CharacterPage() {
  return (
    <RequireProject>
      <CharacterInner />
    </RequireProject>
  )
}
