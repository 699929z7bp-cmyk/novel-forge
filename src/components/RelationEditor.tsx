import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'
import type { CharacterRow, ID, RelationRow } from '../db/types'
import {
  RELATION_TYPE_MAXCOUNT,
  RELATION_TYPE_MAXLEN,
  mergeRelationType,
  relationTypeOptions,
} from '../lib/relations'
import type { RelationIssue } from '../lib/pedigree'
import { noteError } from '../lib/errorLog'
import { restoreSetting, trashSetting } from '../lib/trash'
import { toast } from '../lib/toast'
import {
  clearSaveState,
  markSaveError,
  markSaved,
  markSaving,
  saveLabel,
  useSaveStatus,
} from '../lib/saveStatus'
import { ConfirmButton } from './ConfirmButton'
import { Btn, EmptyHint, Input, Select } from './ui'
import { REL_FILTERS, emptyFilterText, filterCounts, filterRelations, type RelFilter } from '../lib/relationFilter'
import { defaultOpenTypes, groupCaption, groupRelations, groupsFoot, shouldGroup } from '../lib/relationGroups'
import { directionHint } from '../lib/relationSemantics'

/**
 * 关系编辑：一条 = 两个人 + 关系类型 + 建立章 + 备注。
 * 大多是对称边（血缘/婚姻/盟友/对立/竞争），存一次就行；师徒、上下级、暗恋有方向，按「谁对谁」存一行。同一对人可以有多条（先盟友后对立）。
 *
 * 保存链路与 EntityList 同构：350ms 防抖、失败回队、卸载 flush、只读双保险。
 * 关系说明输入框逐键写库既费同步又吞异常，这里不再裸调 `db.relations.update`。
 */
function Row({
  row,
  characters,
  readOnly,
  onDelete,
  chapterCount = 0,
  types,
  onAddType,
}: {
  row: RelationRow
  characters: CharacterRow[]
  readOnly: boolean
  /** 删除走父级：回收站 + 撤销 + Ctrl+Z 是同一件事，只在父级挂一次 */
  onDelete?: (row: RelationRow) => void
  /** 这本书现在有幾章：章号超过它就是「还不存在的章」 */
  chapterCount?: number
  /** 可选的关系类型：预设 8 种 + 本书自建的（C-P2-1） */
  types: string[]
  /** 新建一个自定义类型；返回落库后的类型名，null = 没加成 */
  onAddType?: (name: string) => Promise<string | null>
}) {
  const [draft, setDraft] = useState<RelationRow>(row)
  const pending = useRef<Record<string, unknown>>({})
  const timer = useRef<number | undefined>(undefined)
  const dirty = useRef(false)
  const flushRef = useRef<() => Promise<void>>(async () => {})
  const warned = useRef(false)
  const save = useSaveStatus((s) => s.map[`relations:${row.id ?? 'new'}`])
  const label = saveLabel(save)

  useEffect(() => {
    if (!dirty.current) setDraft(row)
  }, [row])

  const commit = async () => {
    window.clearTimeout(timer.current)
    const changes = { ...pending.current }
    if (row.id == null || Object.keys(changes).length === 0) return
    if (readOnly) {
      pending.current = {}
      return
    }
    pending.current = {}
    try {
      await db.relations.update(row.id, { ...changes, updatedAt: Date.now() } as Partial<RelationRow>)
      dirty.current = false
      warned.current = false
      markSaved('relations', row.id)
      if (Object.keys(pending.current).length === 0) dirty.current = false
    } catch (err) {
      pending.current = { ...changes, ...pending.current }
      markSaveError('relations', row.id)
      noteError(err, 'relation-save')
      if (!warned.current) {
        warned.current = true
        toast('这条关系没存进本机，改动还在', 'error', {
          label: '重试',
          run: () => {
            warned.current = false
            void flushRef.current()
          },
        })
      }
    }
  }
  flushRef.current = commit

  useEffect(() => {
    const flushNow = () => void flushRef.current()
    const onHidden = () => {
      if (document.visibilityState === 'hidden') flushNow()
    }
    document.addEventListener('visibilitychange', onHidden)
    window.addEventListener('pagehide', flushNow)
    window.addEventListener('beforeunload', flushNow)
    return () => {
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('pagehide', flushNow)
      window.removeEventListener('beforeunload', flushNow)
      window.clearTimeout(timer.current)
      flushNow()
      window.setTimeout(() => clearSaveState('relations', row.id), 1000)
    }
  }, [])

  const patch = (key: string, val: unknown) => {
    if (readOnly) return
    setDraft((d) => ({ ...d, [key]: val }) as RelationRow)
    pending.current = { ...pending.current, [key]: val }
    dirty.current = true
    markSaving('relations', row.id)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void flushRef.current(), 350)
  }

  /**
   * 自定义类型（C-P2-1）：选到「+ 自定义类型…」才展开一行输入。
   * 不做常驻输入框 —— 30 条关系里 29 条用的是预设，多一个空格就是每天多看一眼。
   */
  const [typeOpen, setTypeOpen] = useState(false)
  const [typeName, setTypeName] = useState('')
  const [typeBusy, setTypeBusy] = useState(false)
  const commitType = async () => {
    if (typeBusy || readOnly) return
    setTypeBusy(true)
    try {
      const name = await onAddType?.(typeName)
      if (name) {
        patch('type', name)
        setTypeOpen(false)
        setTypeName('')
      }
    } finally {
      setTypeBusy(false)
    }
  }

  const del = async () => {
    if (readOnly || row.id == null) return
    // 先把没落库的 350ms 输入冲掉，免得回收站里存的是「半截备注」
    await flushRef.current()
    clearSaveState('relations', row.id)
    onDelete?.(row)
  }

  /** 这条边怎么称呼：「顾长风 → 沈砚 · 对立」。回收站、toast、读屏都用这一句 */
  const nameOf = (id: number) => characters.find((c) => c.id === id)?.name || '未命名'
  const edgeLabel = `${nameOf(row.fromId)} → ${nameOf(row.toId)} · ${draft.type}`
  /**
   * 章号超出这本书的章数（C-P1-2）：不拦保存 —— 常见是先记关系、后补章。
   * 但必须说清楚，不然 12 章的书里安静地躺着一个「第 99 章」。
   */
  const overChapter = chapterCount > 0 && draft.sinceChapter != null && draft.sinceChapter > chapterCount

  /** 有向类型才有的一句话：「方向：沈砚是周岚的师父」。挂反了当场看得见 */
  const dirHint = directionHint(draft.type, nameOf(draft.fromId), nameOf(draft.toId))

  const options = characters.map((c) => (
    <option key={c.id} value={c.id}>
      {c.name || '未命名'}
    </option>
  ))

  return (
    <div className="grid items-center gap-2 rounded-xl border border-line/80 bg-surface px-3 py-2 grid-cols-12">
      <div className="col-span-3">
        <Select
          aria-label="关系起点"
          value={String(draft.fromId)}
          disabled={readOnly}
          onChange={(e) => patch('fromId', Number(e.target.value))}
        >
          {options}
        </Select>
      </div>
      <div className="col-span-2">
        <Select
          aria-label="关系类型"
          data-testid="nf-rel-type"
          className="ctl-select-tight"
          value={draft.type}
          disabled={readOnly}
          onChange={(e) => {
            // 这一项不是类型，是「再加一种」的入口：不改数据，只把输入行张开
            if (e.target.value === '__custom__') {
              setTypeOpen(true)
              return
            }
            patch('type', e.target.value)
          }}
        >
          {/* types 已经是「预设 8 种 + 本书自建」，父级按这个顺序算好传下来 */}
          {types.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
          {/* 旧数据里的类型不在任何一张表里也照原样列出来，别把作者写过的东西弄丢 */}
          {!types.includes(draft.type) && <option value={draft.type}>{draft.type}</option>}
          {!readOnly && (
            /* 标签只留 4 个字：这格只有 2 栏宽（46px 可用），「+ 自定义类型…」实测 97px，会被箭头切掉一半 */
            <option value="__custom__" title="加一种这本书专用的关系类型">
              自定义…
            </option>
          )}
        </Select>
      </div>
      <div className="col-span-3">
        <Select
          aria-label="关系终点"
          value={String(draft.toId)}
          disabled={readOnly}
          onChange={(e) => patch('toId', Number(e.target.value))}
        >
          {options}
        </Select>
      </div>
      {/* warn 描边挂在格子上：Input 自带 .ctl 的边框/底色，直接改 class 会被它压掉 */}
      <div className={`col-span-2 ${overChapter ? 'rounded-lg ring-1 ring-warn-line-strong' : ''}`}>
        <Input
          type="number"
          min={1}
          max={chapterCount > 0 ? chapterCount : undefined}
          aria-label="从第几章开始"
          aria-invalid={overChapter || undefined}
          title={overChapter ? `这本书只有 ${chapterCount} 章` : undefined}
          value={draft.sinceChapter == null ? '' : String(draft.sinceChapter)}
          placeholder="第几章"
          disabled={readOnly}
          onChange={(e) => {
            const n = Number(e.target.value)
            patch('sinceChapter', e.target.value === '' || !Number.isFinite(n) || n < 1 ? null : Math.floor(n))
          }}
        />
      </div>
      <div className="relative col-span-2 justify-self-end">
        {readOnly ? (
          <span className="text-small text-ink-soft/85">{label.text}</span>
        ) : (
          <ConfirmButton
            onConfirm={del}
            itemName={edgeLabel}
            title="删进回收站，7 天内可恢复"
            detail="移入回收站，7 天内可恢复；toast 的「撤销」和 Ctrl+Z 能立刻撤回"
            popover
            className="text-small text-ink-soft/85 transition-[color,background-color,border-color,box-shadow,transform,opacity] hover:text-danger-ink"
          >
            {/* 名字给读屏，眼睛看见的还是两个字 */}
            <span aria-hidden>删除</span>
          </ConfirmButton>
        )}
      </div>
      {overChapter && (
        <div className="col-span-12 -mt-1 text-small leading-relaxed text-warn-ink-soft">
          这本书只有 {chapterCount} 章 —— 第 {draft.sinceChapter} 章还不存在。章号先照你说的存着，写到那一章再回来改。
        </div>
      )}
      <div className="col-span-12 flex items-center gap-2">
        <Input
          aria-label="关系说明"
          maxLength={80}
          className="min-w-0 flex-1"
          value={draft.note}
          placeholder="这条关系的一句话说明（可空）"
          disabled={readOnly}
          onChange={(e) => patch('note', e.target.value)}
        />
        {/* 80 字上限（C-P1-2 / C-P2-10）：不写计数，作者永远不知道自己快到顶了 */}
        <span className="shrink-0 text-small tabular-nums text-ink-soft/85" aria-hidden>
          {draft.note.length}/80
        </span>
      </div>
      {dirHint && (
        <div
          data-testid="nf-rel-dir"
          className="col-span-12 -mt-1 text-small leading-relaxed text-ink-soft/85"
        >
          {dirHint}
        </div>
      )}
      {typeOpen && (
        <div
          data-testid="nf-rel-type-new"
          className="col-span-12 flex flex-wrap items-center gap-2 rounded-lg border border-brand/25 bg-brand/8 px-2 py-1.5"
        >
          <span className="text-small text-ink-soft">新类型</span>
          <Input
            aria-label="新关系类型名"
            maxLength={RELATION_TYPE_MAXLEN}
            className="min-w-0 flex-1"
            value={typeName}
            placeholder={`最多 ${RELATION_TYPE_MAXLEN} 个字，例如「夺舍」`}
            onChange={(e) => setTypeName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void commitType()
              }
              if (e.key === 'Escape') {
                setTypeOpen(false)
                setTypeName('')
              }
            }}
          />
          <button
            type="button"
            data-testid="nf-rel-type-save"
            disabled={typeBusy || !typeName.trim()}
            onClick={() => void commitType()}
            className="min-h-7 rounded-md border border-brand/45 bg-surface px-2 py-0.5 text-small text-brand transition-colors hover:bg-brand/8 disabled:cursor-not-allowed disabled:opacity-40"
          >
            存成这本书的类型
          </button>
          <button
            type="button"
            onClick={() => {
              setTypeOpen(false)
              setTypeName('')
            }}
            className="min-h-7 rounded-md border border-line px-2 py-0.5 text-small text-ink-soft transition-colors hover:text-ink"
          >
            取消
          </button>
          <span className="w-full text-small leading-relaxed text-ink-soft/85">
            存下来以后，这本书每条关系都能直接选它；换设备、备份、同步都跟着书走。
          </span>
        </div>
      )}
    </div>
  )
}

export function RelationEditor({
  projectId,
  characters,
  focusId = null,
  readOnly = false,
  issues = [],
  onFixed,
  filter: filterProp,
  onFilterChange,
  chapterCount = 0,
}: {
  projectId: number
  characters: CharacterRow[]
  /** 只显示这个人的关系；null 为全部。由上面的谱系图点选驱动 */
  focusId?: number | null
  readOnly?: boolean
  /** 体检出的关系硬伤：自连 / 悬空 / 重复，逐条给修复入口 */
  issues?: RelationIssue[]
  onFixed?: () => void
  /** 受控筛选：体检条「关系硬伤 N 处」点进来时由外面置为 issue；不传就自己管 */
  filter?: RelFilter
  onFilterChange?: (v: RelFilter) => void
  /** 这本书的章数：章号超过它就是「还不存在的章」 */
  chapterCount?: number
}) {
  const relations = useLiveQuery(
    () => db.relations.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  /**
   * 本书的关系类型（C-P2-1）：预设 8 种 + 作者自己加的。
   * 存在项目行上而不是 localStorage —— 关系类型是这本书的设定，换设备必须还在。
   */
  const project = useLiveQuery(() => db.projects.get(projectId), [projectId])
  const types = relationTypeOptions(project?.relationTypes)

  // 钩子必须在提前 return 之前：relations 还没读出来时也不能少一个 useRef / useEffect
  /** 最近一次删除进回收站的那几条：撤销与 Ctrl+Z 共用（relation-trash） */
  const lastTrash = useRef<ID[]>([])

  const nameOf = (id: ID) => characters.find((c) => c.id === id)?.name || '未命名'
  const labelOf = (r: RelationRow) => `${nameOf(r.fromId)} → ${nameOf(r.toId)} · ${r.type}`

  const undoLast = () => {
    const ids = lastTrash.current
    if (ids.length === 0) return
    lastTrash.current = []
    void Promise.all(ids.map((id) => restoreSetting(id))).then(() => {
      onFixed?.()
      toast(ids.length > 1 ? `已恢复 ${ids.length} 条关系` : '已恢复这条关系', 'ok')
    })
  }

  // effect 只挂一次（依赖 readOnly），里面必须走 ref，否则会一直调用首帧那个 onFixed
  const undoRef = useRef(undoLast)
  undoRef.current = undoLast

  /** Ctrl/Cmd+Z 撤销上一次删除：和 toast 上的「撤销」走同一条恢复路径（B4） */
  useEffect(() => {
    if (readOnly) return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z' || e.shiftKey) return
      const el = e.target as HTMLElement | null
      const tag = el?.tagName.toLowerCase()
      // 输入框里的 Ctrl+Z 属于文字编辑，别抢
      if (tag === 'input' || tag === 'textarea' || el?.isContentEditable) return
      if (lastTrash.current.length === 0) return
      e.preventDefault()
      undoRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [readOnly])

  /** 三种看法 + 类型下拉（C-P1-1）；和 focusId 叠在一起生效 */
  const [selfFilter, setSelfFilter] = useState<RelFilter>('all')
  const [typeFilter, setTypeFilter] = useState('')
  const curFilter = filterProp ?? selfFilter
  const setCurFilter = (v: RelFilter) => {
    setSelfFilter(v)
    onFilterChange?.(v)
  }
  const clearFilters = () => {
    setCurFilter('all')
    setTypeFilter('')
  }

  /** 超过一页就换成分组视图（0.1.85）：组头一行一类，点一下收放 */
  const [openTypes, setOpenTypes] = useState<string[]>([])

  // 硬伤 id 来自体检（relationLint），chip 上的数字和「点了能剩几条」必须同源
  const issueIds = issues.map((i) => i.id)
  const shown = filterRelations(relations ?? [], { focusId, filter: curFilter, type: typeFilter, issueIds })
  const grouping = shouldGroup(shown.length)
  const groups = grouping ? groupRelations(shown) : []
  // 组头随筛选变，展开态跟着重算：默认只展开最大的那一组
  const groupKey = groups.map((g) => `${g.type}:${g.rows.length}`).join('|')
  useEffect(() => {
    setOpenTypes(grouping ? defaultOpenTypes(groups) : [])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupKey, focusId, curFilter, typeFilter])

  if (!relations) return <div className="h-20 animate-pulse rounded-xl bg-paper-deep" />

  const counts = filterCounts(relations, { focusId, type: typeFilter, issueIds })
  const filtering = curFilter !== 'all' || typeFilter !== ''
  /**
   * 0.5.2（批次 C）：这里以前用 counts.all === 0 判「真没有」，
   * 但 counts.all 本身已经被类型筛过 —— 选了「血缘」而这个人只有盟友时，
   * 页面会说「这个人还没有关系」。实际上他有，只是被这类筛掉了。
   * 现在只有「这个人一条边都没有」或「一本书都没有关系」才走真没有那条。 */
  const noneForFocus =
    focusId != null && !(relations ?? []).some((r) => r.fromId === focusId || r.toId === focusId)
  const trulyEmpty = (relations ?? []).length === 0 || (curFilter === 'all' && !typeFilter && noneForFocus)

  /** 新建一种自定义关系类型：落库到项目行，然后这条关系直接用上 */
  const addType = async (raw: string): Promise<string | null> => {
    if (readOnly) return null
    const res = mergeRelationType(project?.relationTypes, raw)
    if (res.reason === 'empty') {
      toast('先给它起个名字', 'error')
      return null
    }
    if (res.reason === 'limit') {
      toast(`这本书已经自建了 ${RELATION_TYPE_MAXCOUNT} 种关系类型，够用了`, 'error')
      return null
    }
    if (res.reason === 'dup') {
      toast(`「${res.type}」已经有了，直接选它就行`, 'ok')
      return res.type
    }
    try {
      await db.projects.update(projectId, { relationTypes: res.list, updatedAt: Date.now() })
      toast(`已加上「${res.type}」，这本书每条关系都能选它`, 'ok')
      return res.type
    } catch (err) {
      noteError(err, 'relation-type-add')
      toast('这个类型没存进项目，再试一次', 'error')
      return null
    }
  }

  const add = async () => {
    if (readOnly) return
    // 正在只看某个人时，新边默认从他出发，省一次下拉
    const a = focusId ?? characters[0]?.id
    const b = characters.find((c) => c.id !== a)?.id
    if (a == null || b == null) return
    if (relations.some((r) => r.fromId === a && r.toId === b && r.type === '盟友')) {
      toast('这两个人已经有一条「盟友」关系了；要记变化请改类型或说明', 'error')
      return
    }
    try {
      await db.relations.add({
        projectId,
        fromId: a,
        toId: b,
        type: '盟友',
        sinceChapter: null,
        note: '',
        createdAt: now(),
        updatedAt: now(),
      } as RelationRow)
    } catch (err) {
      noteError(err, 'relation-add')
      toast('这条关系没加上，再试一次', 'error')
    }
  }

  const trashRows = async (rows: RelationRow[], single: boolean) => {
    if (readOnly) return
    const ids: ID[] = []
    for (const r of rows) {
      const id = await trashSetting('relations', r, labelOf(r))
      if (id != null) ids.push(id)
    }
    if (ids.length === 0) return
    lastTrash.current = ids
    onFixed?.()
    toast(single ? `已把「${labelOf(rows[0])}」移入回收站` : `已把 ${ids.length} 条关系移入回收站`, 'ok', {
      label: '撤销',
      run: undoLast,
    })
  }

  const broken = relations.filter(
    (r) => !characters.some((c) => c.id === r.fromId) || !characters.some((c) => c.id === r.toId),
  )

  const purgeBroken = async () => {
    if (readOnly) return
    try {
      await trashRows(broken, false)
    } catch (err) {
      noteError(err, 'relation-purge')
      toast('没清理干净，再试一次', 'error')
    }
  }

  const fixIssue = async (issue: RelationIssue) => {
    if (readOnly || issue.id == null) return
    const target = relations.find((r) => r.id === issue.id)
    if (!target) return
    try {
      await trashRows([target], true)
    } catch (err) {
      noteError(err, 'relation-fix')
      toast('没删掉，再试一次', 'error')
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-small leading-relaxed text-ink-soft">
          关系两边对等，存一次就够；师徒、上下级、暗恋有方向，按「谁对谁」填。「第几章」记它在哪章建立。
        </p>
        <Btn onClick={add} disabled={readOnly || characters.length < 2} className="px-2.5 py-1 text-small">
          + 连一条关系
        </Btn>
      </div>

      {/* 三种看法 + 类型（C-P1-1）：数字就写在 chip 上，别让人点开才知道有几条 */}
      {relations.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-small" data-testid="nf-rel-filters">
          {REL_FILTERS.map((f) => {
            const n = f.key === 'all' ? counts.all : f.key === 'issue' ? counts.issue : counts.nochapter
            const on = curFilter === f.key
            // 0.5.2（批次 C · F1）：0 条的那枚不许点。
            // 以前只给灰样式，点下去还是切过去 → 列表清空 + 冒出「清除筛选」，
            // 等于让人点一个"把页面弄空"的按钮。当前已经选中时留着可点，否则退不出来。
            const dead = n === 0 && !on && f.key !== 'all'
            return (
              <button
                key={f.key}
                type="button"
                aria-pressed={on}
                disabled={dead}
                aria-disabled={dead || undefined}
                title={dead ? `${f.label}：现在一条也没有` : undefined}
                onClick={() => setCurFilter(f.key)}
                className={`min-h-7 inline-flex items-center gap-1 rounded-md border px-2 py-0.5 transition-colors ${
                  on
                    ? 'border-brand/45 bg-brand/8 text-brand'
                    : dead
                      ? 'cursor-not-allowed border-line/70 text-ink-soft/45'
                      : 'border-line text-ink-soft hover:text-ink'
                }`}
              >
                {f.label}
                <b className="tabular-nums font-medium">{n}</b>
              </button>
            )
          })}
          <Select
            compact
            aria-label="按关系类型筛选"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
          >
            <option value="">全部类型</option>
            {types.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
          {/* 0.5.2（批次 C · D10）：筛空了就把「清除筛选」交给下面空态那一条，
              同一个动作不再一行里一条、空态里一条 */}
          {filtering && shown.length > 0 && (
            <button
              type="button"
              onClick={clearFilters}
              className="min-h-7 ml-auto rounded-md border border-line px-2 py-0.5 text-small text-ink-soft transition-colors hover:text-ink"
            >
              清除筛选
            </button>
          )}
        </div>
      )}

      {/* 已经筛到「只看硬伤」时，这条提示和下面的列表是同一批东西，别叠着占两屏 */}
      {issues.length > 0 && curFilter !== 'issue' && (
        <div className="space-y-1.5 rounded-lg border border-warn-line bg-warn-bg px-3 py-2 text-small text-warn-ink-soft">
          <span className="font-medium">关系里有 {issues.length} 处硬伤，点一条删一条：</span>
          {issues.slice(0, 6).map((issue, i) => (
            <div key={`${issue.id}-${i}`} className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1">{issue.text}</span>
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => void fixIssue(issue)}
                  className="min-h-7 rounded border border-warn-line-strong bg-surface px-1.5 py-0.5 hover:bg-warn-bg-strong"
                >
                  删掉这条
                </button>
              )}
            </div>
          ))}
          {issues.length > 6 && <span className="text-ink-soft/85">还有 {issues.length - 6} 处，删完再刷新这里。</span>}
        </div>
      )}

      {characters.length < 2 ? (
        <EmptyHint>至少要有两个人物才能连关系。先在上面加人。</EmptyHint>
      ) : shown.length === 0 && trulyEmpty ? (
        <EmptyHint>
          {focusId == null
            ? '还没有关系。主角和对手之间连一条「对立」，谱系图就有骨架了。'
            : '这个人还没有关系。用上面的「+ 连一条关系」把他接进网里。'}
        </EmptyHint>
      ) : shown.length === 0 ? (
        // 被筛空 ≠ 真没有：这两种情况说反了，作者会以为关系丢了
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-line px-3 py-4 text-small text-ink-soft">
          <span>{emptyFilterText({ filter: curFilter, type: typeFilter, focusId })}</span>
          <button
            type="button"
            onClick={clearFilters}
            className="min-h-7 rounded-md border border-line px-2 py-0.5 transition-colors hover:border-ink-soft/60 hover:text-ink"
          >
            清除筛选
          </button>
        </div>
      ) : grouping ? (
        // 线多到一页装不下时：按类型收成几组，组头写条数 + 未标章数，点一下收放。
        // 组内按建立章升序 —— 一类关系按时间铺开，就是这条关系线的演变史。
        <div className="max-h-[300px] space-y-2 overflow-y-auto pr-0.5" data-testid="nf-rel-groups" data-rel-rows="1">
          {groups.map((g) => {
            const open = openTypes.includes(g.type)
            return (
              <div key={g.type} className="overflow-hidden rounded-xl border border-line bg-surface/60">
                <button
                  type="button"
                  aria-expanded={open}
                  data-testid="nf-rel-group"
                  onClick={() =>
                    setOpenTypes((prev) =>
                      prev.includes(g.type) ? prev.filter((t) => t !== g.type) : [...prev, g.type],
                    )
                  }
                  className="min-h-7 flex w-full items-center gap-2 px-3 py-1.5 text-left text-small transition-colors hover:bg-paper-deep/40"
                >
                  <span className="w-3 shrink-0 text-ink-soft/85">{open ? '▾' : '▸'}</span>
                  <span className="font-medium text-ink">{g.type}</span>
                  <b className="tabular-nums font-medium text-ink-soft">{g.rows.length} 条</b>
                  {g.nochapter > 0 && <span className="text-warn-ink-soft">{g.nochapter} 条未标章</span>}
                  <span className="ml-auto shrink-0 text-ink-soft/85" title={groupCaption(g)}>
                    {open ? '收起' : '展开'}
                  </span>
                </button>
                {open && (
                  <div className="space-y-2 border-t border-line/70 px-2 py-2" data-testid="nf-rel-group-body">
                    {g.rows.map((r) => (
                      <Row
                        key={r.id}
                        row={r}
                        characters={characters}
                        readOnly={readOnly}
                        chapterCount={chapterCount}
                        types={types}
                        onAddType={addType}
                        onDelete={(row) => void trashRows([row], true)}
                      />
                    ))}
                  </div>
                )}
              </div>
            )
          })}
          <div
            className="flex flex-wrap items-center gap-2 pb-1 text-small text-ink-soft/85"
            data-testid="nf-rel-groups-foot"
          >
            <span>{groupsFoot(groups, shown.length)}</span>
            {/* 分页撤了，但「一次全看完」的能力不能跟着没：一键全开 / 全收 */}
            <button
              type="button"
              onClick={() =>
                setOpenTypes(openTypes.length >= groups.length ? [] : groups.map((g) => g.type))
              }
              className="min-h-7 ml-auto rounded-md border border-line px-2 py-0.5 transition-colors hover:border-ink-soft/60 hover:text-ink"
            >
              {openTypes.length >= groups.length ? '收起全部' : '展开全部'}
            </button>
          </div>
        </div>
      ) : (
        // 8 条长备注就能把这一节撑到 1000px，把「弧线速览」「人物档案」顶到三屏之外。
        // 列表本身给个视口上限、自己滚；上面「+ 连一条关系」和下面的失效清理始终露在外面。
        <div className="max-h-[300px] space-y-2 overflow-y-auto pr-0.5" data-testid="nf-rel-rows" data-rel-rows="1">
          {shown.map((r) => (
            <Row
              key={r.id}
              row={r}
              characters={characters}
              readOnly={readOnly}
              chapterCount={chapterCount}
              types={types}
              onAddType={addType}
              onDelete={(row) => void trashRows([row], true)}
            />
          ))}
        </div>
      )}

      {broken.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-warn-line bg-warn-bg px-3 py-2 text-small text-warn-ink-soft">
          <span>有 {broken.length} 条关系指向已删除的人物，画图时会自动跳过；人物从回收站恢复后这些边会自己回来。</span>
          {!readOnly && (
            <ConfirmButton
              title="清理失效关系"
              onConfirm={() => void purgeBroken()}
              className="ml-auto rounded-md border border-warn-line-strong bg-surface px-2 py-0.5 text-small text-warn-ink-soft hover:bg-warn-bg-strong"
            >
              清理失效关系
            </ConfirmButton>
          )}
        </div>
      )}
    </div>
  )
}

