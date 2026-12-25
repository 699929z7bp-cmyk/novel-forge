import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Table } from 'dexie'
import type { ID, SettingTableName } from '../db/types'
import { toast } from '../lib/toast'
import { noteError } from '../lib/errorLog'
import { clearSaveState, markSaveError, markSaved, markSaving, saveLabel, useSaveStatus } from '../lib/saveStatus'
import { clampVolume, isVolumeKey } from '../lib/volume'
import { restoreSetting, trashSetting } from '../lib/trash'
import { db } from '../db/db'
import { Btn, Badge, Checkbox, EmptyHint, Input, Select, Textarea } from './ui'
import { lifecycleOf } from '../lib/settingLifecycle'
import { Dialog } from './Dialog'
import { TagInput } from './TagInput'
import { ConfirmButton } from './ConfirmButton'
import { actorsOf, filterByActor, historyOf, recordHistory, rollbackTo, type HistoryEntry } from '../lib/settingHistory'
import { diffLines, diffLabel } from '../lib/settingDiff'
import { exportCard, factionCard } from '../lib/export/card'
import { QUERY_HINT, highlightOf, matchClauses, parseQuery } from '../lib/searchQuery'
import { VOLUME_MAX, countByVolume, splitVolumes, volumeLabel } from '../lib/settingVolume'
import { tabOfTable } from '../lib/settingTabs'
import { templateCsv, templateFileName } from '../lib/settingTemplate'
import { SettingHistoryDiff } from './SettingHistoryDiff'
import { discardDraft, onDiscardDraft } from '../lib/settingDraftBus'
import type { RefSummary } from '../lib/settingIndex'
import { cascadeFactionRename, syncFactionIds } from '../lib/factionRelations'
import type { FieldDef } from '../lib/settingFields'

import { insertIntoField } from '../lib/fieldInsert'
import { trackField } from '../lib/fieldTarget'
import { SettingMaterial } from './SettingMaterial'
/**
 * 设定工作台（B2-4 ~ B2-9）。
 *
 * 以前一栏 = 一串全展开的卡片：16 条名词就是 8,900px 的滚动条，
 * 想改第三个字段得先滚过三张卡。这里换成「列表行 + 右侧详情」：
 *  - 左：分区（在页面里）
 *  - 中：一行一条，56 / 44 / 32 三档密度
 *  - 右：只有选中的那条渲染字段
 * 输入仍然按字段防抖落库，保存状态仍在详情头部 —— B1 的可信度不能因为重排丢掉。
 */

export interface RowLike {
  id?: ID
  projectId: ID
  createdAt: number
  updatedAt: number
}

/** 字段定义在 lib/settingFields（单一真源）；这里再导出一次，老的 import 不用改。 */
export type { FieldDef }

/**
 * 两档，不是三档。「密集」那一档砍掉了摘要，只剩名字 —— 名字本身在正文里就能看到，
 * 少了摘要，这一栏就不能读，只能在里面点来点去。留两档：能读的、更紧但仍能读的。
 */
export type Density = 'comfy' | 'compact'
export type QuickKey = 'all' | 'no-volume' | 'unnamed' | 'missing'

export interface QuickExtra {
  key: string
  label: string
  test: (row: Record<string, unknown>) => boolean
}

export interface WorkbenchConfig<T extends RowLike> {
  table: Table<T, number>
  fields: FieldDef[]
  titleKey: string
  addLabel: string
  rows: T[]
  /** 列表第二行：一句定义 / 职责，空则只显示名字 */
  summary?: (r: T) => string
  /** 往库里写之前拦一下：返回一句话就拦下（如「这一维已经有一条」） */
  validateField?: (key: string, value: unknown, row: T) => string | null
  /** 详情里只读的派生块：成员反查、等级表联动这类不该手填的东西 */
  detailAside?: (r: T) => ReactNode
  badge?: (r: T) => ReactNode
  /** 类型下拉筛选（字段值） */
  typeFilter?: { key: string; label: string; options: readonly string[] }
  /** 额外快筛：已退场 / 旧类型 这类只有某栏才有的条件 */
  quickExtras?: QuickExtra[]
  makeDefault: (rows: T[]) => Omit<T, 'id'>
  empty?: string
  hint?: ReactNode
  /** 详情顶部附加面板（AI 辅助等） */
  detailTop?: ReactNode
  /** 列表工具栏里的这一栏专属动作（名词表的「从正文反推」，与导入并列） */
  toolbarExtra?: ReactNode
  /** 详情底部的这一栏专属提示（旧类型、迁移说明） */
  detailNote?: (r: T) => ReactNode
  requiredKeys?: string[]
}

const DENSITY_ORDER: Density[] = ['comfy', 'compact']
const DENSITY_LABEL: Record<Density, string> = { comfy: '宽松', compact: '紧凑' }
const DENSITY_H: Record<Density, string> = { comfy: 'min-h-14', compact: 'min-h-11' }
const DENSITY_KEY = 'nf:setting-density'

/**
 * 列表排序：默认是库顺序（order / createdAt，作者自己排的那个次序），
 * 其余五种是作家真的会问的问题——「这卷还差什么」「哪些写了却没用过」「先出场的是谁」。
 * 只换看法，不改库里的 order：排一下看看，不该把作者手排的次序冲掉。
 */
export type SortKey = 'order' | 'recent' | 'name' | 'volume'
const SORT_ORDER: SortKey[] = ['order', 'recent', 'name', 'volume']
const SORT_LABEL: Record<SortKey, string> = {
  order: '库顺序',
  recent: '最近改',
  name: '按名字',
  volume: '按卷次',
}
const SORT_KEY = 'nf:setting-sort'

/**
 * 960–1179：列表在上、详情在下（与 CSS 的 min-[1180px] 同一档）。
 * JS 里也得判一次：选完一行要把详情顶进视口，否则点了像没反应。
 */
const STACK_BREAKPOINT = 1180

/**
 * 列表窗口（U-7）。
 *
 * 300 条以上一次性铺开，DOM 会堆到 17k px、切栏时明显顿一下；而设定库到后期
 * 名词上百条是常态。超过 WINDOW_MIN 条才开窗，首屏 WINDOW_INIT 行，滚到底部
 * 附近再加 WINDOW_STEP —— 小库完全不受影响（不做「虚拟滚动」那种估算行高的把戏：
 * 这里有三种密度、有无摘要、有无卷标，行高不定，估错了就是跳动和错位）。
 */
const WINDOW_MIN = 200
const WINDOW_INIT = 60
const WINDOW_STEP = 80
/** 离底部还有这么远就先加一批，滚到底之前数据已经在了 */
const WINDOW_AHEAD_PX = 800

const toneClass = (tone: 'muted' | 'ok' | 'warn' | 'busy'): string =>
  tone === 'warn'
    ? 'text-danger-ink'
    : tone === 'ok'
      ? 'text-brand/80'
      : tone === 'busy'
        ? 'text-ink-soft'
        : 'text-ink-soft/85'

const sortKey = (r: RowLike): number => {
  const rec = r as unknown as Record<string, unknown>
  const v = rec.order ?? rec.index
  return typeof v === 'number' ? v : r.createdAt
}

/** 搜索命中的字包一层 <mark>：列表里 60 条，得让人一眼看见是哪三个字对上了 */
export function Highlight({ text, q }: { text: string; q: string }) {
  const kw = q.trim()
  if (!kw) return <>{text}</>
  const lower = text.toLowerCase()
  const k = kw.toLowerCase()
  const parts: ReactNode[] = []
  let at = 0
  let i = lower.indexOf(k)
  while (i >= 0) {
    if (i > at) parts.push(text.slice(at, i))
    parts.push(
      <mark key={`${i}-${parts.length}`} className="rounded-sm bg-brand/15 px-0.5 text-ink">
        {text.slice(i, i + k.length)}
      </mark>,
    )
    at = i + k.length
    i = lower.indexOf(k, at)
  }
  if (at < text.length) parts.push(text.slice(at))
  return <>{parts}</>
}

const CUSTOM_OPT = '__nf_custom__'

/**
 * 下拉 + 「＋ 自定义…」（世界观维度用）。
 *
 * 仍然是一个 <select>：键盘、读屏、e2e 的老习惯都不变；
 * 只有选了自定义那一项，才换成输入框。架空世界要加「灵脉分布」，
 * 但自由文本会让同一维度写出三个名字 —— 所以是「从下拉里开的口子」，不是把整栏改成输入框。
 */
function SelectField({
  f,
  value,
  onChange,
  labelId,
  readOnly,
}: {
  f: FieldDef
  value: unknown
  onChange: (v: unknown) => void
  labelId: string
  readOnly: boolean
}) {
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState('')
  const v = String(value ?? '')

  if (adding && f.custom) {
    const commit = () => {
      const t = draft.trim()
      if (!t) return
      onChange(t)
      setAdding(false)
      setDraft('')
    }
    return (
      <div className="flex items-center gap-1.5" data-setting-field={f.key}>
        <Input
          autoFocus
          aria-labelledby={labelId}
          value={draft}
          placeholder={f.customPlaceholder}
          disabled={readOnly}
          className="h-8"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              commit()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              setAdding(false)
              setDraft('')
            }
          }}
        />
        <Btn size="sm" onClick={commit} disabled={readOnly || !draft.trim()}>
          用这个
        </Btn>
        <button
          type="button"
          onClick={() => {
            setAdding(false)
            setDraft('')
          }}
          className="shrink-0 text-small text-ink-soft underline decoration-line underline-offset-2 hover:text-ink"
        >
          取消
        </button>
      </div>
    )
  }

  // 旧数据里的值不在选项表里，也得能显示出来，否则一打开就变「未选」
  const opts = value != null && v !== '' && !f.options?.includes(v) ? [v, ...(f.options ?? [])] : (f.options ?? [])
  return (
    <Select
      aria-labelledby={labelId}
      data-setting-field={f.key}
      value={v}
      onChange={(e) => {
        if (e.target.value === CUSTOM_OPT) {
          setAdding(true)
          return
        }
        onChange(e.target.value)
      }}
      disabled={readOnly}
    >
      <option value="">未选</option>
      {opts.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
      {f.custom && <option value={CUSTOM_OPT}>{f.customLabel ?? '＋ 自定义…'}</option>}
    </Select>
  )
}

function renderField(
  f: FieldDef,
  value: unknown,
  onChange: (v: unknown) => void,
  labelId: string,
  readOnly: boolean,
  /** 当前这条自己的名字：盟友/敌对候选里不能把自己列出来 */
  self?: string,
): ReactNode {
  const ro = readOnly ? { disabled: true } : {}
  switch (f.type) {
    case 'textarea':
      return (
        <Textarea
          grow
          rows={1}
          aria-labelledby={labelId}
          data-setting-field={f.key}
          value={String(value ?? '')}
          placeholder={f.placeholder}
          onChange={(e) => onChange(e.target.value)}
          {...ro}
        />
      )
    case 'tags': {
      const vals = (value as string[]) ?? []
      // 候选池里既排除自己这条，也排除已经选上的名字
      const pool = (f.suggest ?? []).filter((n) => n !== self)
      const unknown = pool.length ? vals.filter((v) => v.trim() && !pool.includes(v)) : []
      const rest = pool.filter((n) => !vals.includes(n))
      return (
        <div className="space-y-1" data-setting-field={f.key}>
          <TagInput
            aria-labelledby={labelId}
            value={vals}
            onChange={onChange}
            disabled={readOnly}
          />
          {pool.length > 0 && rest.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 text-small text-ink-soft/85">
              <span>从{f.suggestFrom ?? '现有条目'}选：</span>
              {rest.slice(0, 12).map((n) => (
                <button
                  key={n}
                  type="button"
                  disabled={readOnly}
                  onClick={() => onChange([...vals, n])}
                  className="rounded border border-line px-1.5 py-0.5 text-small text-ink-soft transition-[border-color,color] hover:border-brand/40 hover:text-brand disabled:opacity-50"
                >
                  + {n}
                </button>
              ))}
            </div>
          )}
          {unknown.length > 0 && (
            <p className="text-small leading-relaxed text-warn-ink-soft">
              未登记：{unknown.join('、')} —— 先去{f.suggestFrom ?? '对应栏'}建条目，否则关系连不出来
            </p>
          )}
        </div>
      )
    }
    case 'select':
      return <SelectField f={f} value={value} onChange={onChange} labelId={labelId} readOnly={readOnly} />
    case 'number':
    case 'chapter':
      return (
        <Input
          type="number"
          aria-labelledby={labelId}
          data-setting-field={f.key}
          value={value == null || value === '' ? '' : String(value)}
          placeholder={f.placeholder}
          min={f.min ?? (f.type === 'chapter' ? 1 : undefined)}
          max={f.max}
          step={f.step ?? (f.type === 'chapter' ? 1 : undefined)}
          onChange={(e) => {
            if (e.target.value === '') return onChange(null)
            onChange(f.type === 'chapter' ? clampVolume(e.target.value) : Number(e.target.value))
          }}
          {...ro}
        />
      )
    case 'checkbox':
      return (
        <label className="flex items-center gap-2 py-1 text-small text-ink">
          <Checkbox
            checked={Boolean(value)}
            onChange={(e) => onChange(e.target.checked)}
            data-setting-field={f.key}
            {...ro}
          />
          {f.placeholder ?? '是'}
        </label>
      )
    default:
      return (
        <Input
          aria-labelledby={labelId}
          data-setting-field={f.key}
          value={String(value ?? '')}
          placeholder={f.placeholder}
          onChange={(e) => onChange(e.target.value)}
          {...ro}
        />
      )
  }
}

/* ---------------- 详情 ---------------- */

/** 被收起来的字段数：把「恒显示的名字字段」排除掉，数出来才对得上 */
function seenHiddenCount(fields: FieldDef[], shown: FieldDef[], titleKey: string): number {
  return fields.filter((f) => f.key !== titleKey && !shown.some((x) => x.key === f.key)).length
}

function DetailPane<T extends RowLike>({
  row,
  table,
  fields,
  titleKey,
  readOnly,
  focusSignal,
  detailNote,
  onDeleted,
  onDuplicate,
  onPickSibling,
  refs,
  onOpenChapter,
  guard,
  aside,
  query,
  onEdited,
}: {
  row: T
  table: Table<T, number>
  fields: FieldDef[]
  titleKey: string
  readOnly: boolean
  focusSignal: number
  detailNote?: (r: T) => ReactNode
  onDeleted: () => void
  /** 复制成一条新条目（由外面写库：这里不碰 table.add 的 id 落点） */
  onDuplicate?: () => void
  onPickSibling: (dir: 1 | -1) => void
  /** 这一条被哪些章引用（B3-3）；没建索引时是 undefined */
  refs?: RefSummary
  /** 点章号回正文并高亮（B3-4） */
  onOpenChapter?: (chapterIndex: number, term: string) => void
  /** 字段拦一道：返回一句话就不写库 */
  guard?: (key: string, value: unknown) => string | null
  /** 派生块（只读）：成员反查、等级表联动 */
  aside?: ReactNode
  /** 当前搜索词（只取一个正词）：详情里给一段「为什么这条被搜到」 */
  query?: string
  /** 存进去之后回一句：左栏据此攒「本次改过」浮条（第 7 批 #9） */
  onEdited?: (id: number) => void
}) {
  const [draft, setDraft] = useState<T>(row)
  const [hist, setHist] = useState<HistoryEntry[] | null>(null)
  /** 展开对比的是哪一版（U-8） */
  const [histDiff, setHistDiff] = useState<number | null>(null)
  /** 历史默认只列 6 版，要看更早的要自己展开 */
  const [histAll, setHistAll] = useState(false)
  /**
   * 历史按人筛（第 8 批 #14）：'' = 全部。
   * 一条设定被两个人改过之后，「这版是谁动的」比「一共几版」更要紧 ——
   * 想退回「他改坏之前」得先能只看见他那几版。
   */
  const [histActor, setHistActor] = useState('')
  /**
   * 只看已填（第 7 批 #7）。
   * 人物 / 势力一条有 8–12 个字段，改的时候真正要看的是「填了的那几个」；
   * 默认关（谁也没要求一进来就看不见字段），要看就点一下。
   */
  const [onlyFilled, setOnlyFilled] = useState(false)

  /**
   * 命中片段（批次六 #2）。
   *
   * 详情里全是输入框，没法给「词」加底色 —— 所以在上面单列一段：
   * 把含这个词的字段各截一小段、词本身高亮，作者一眼知道「我为什么看到这条」。
   */
  const snippets = (() => {
    if (!query) return []
    const rec = row as unknown as Record<string, unknown>
    const out: { key: string; label: string; text: string }[] = []
    for (const f of fields) {
      const v = rec[f.key]
      const s = (Array.isArray(v) ? v.join('、') : String(v ?? '')).replace(/\s+/g, ' ')
      if (!s) continue
      const at = s.toLowerCase().indexOf(query)
      if (at < 0) continue
      const from = Math.max(0, at - 18)
      const to = Math.min(s.length, at + query.length + 26)
      out.push({ key: f.key, label: f.label, text: (from > 0 ? '…' : '') + s.slice(from, to) + (to < s.length ? '…' : '') })
      if (out.length >= 2) break
    }
    return out
  })()
  const uid = 'sd'
  const pending = useRef<Record<string, unknown>>({})
  const timer = useRef<number | undefined>(undefined)
  const dirty = useRef(false)
  const flush = useRef<() => Promise<void>>(async () => {})
  const warned = useRef(false)
  const boxRef = useRef<HTMLDivElement>(null)
  const saveEntry = useSaveStatus((s) => s.map[`${table.name}:${row.id ?? 'new'}`])
  const label = saveLabel(saveEntry)

  useEffect(() => {
    if (!dirty.current) setDraft(row)
  }, [row])

  const commit = async () => {
    window.clearTimeout(timer.current)
    const id = row.id
    const changes = { ...pending.current }
    if (id == null || Object.keys(changes).length === 0) return
    if (readOnly) {
      pending.current = {}
      return
    }
    pending.current = {}
    try {
      // 先取旧行：历史要的是「改之前整行长什么样」，光有 diff 回滚时会写出半条数据
      const prev = (await table.get(id)) as Record<string, unknown> | undefined
      await table.update(id, { ...changes, updatedAt: Date.now() } as never)
      warned.current = false
      markSaved(table.name, id)
      onEdited?.(id)
      if (prev) {
        const after = { ...prev, ...changes, updatedAt: Date.now() }
        void recordHistory(table.name, prev, after, '修改').then(() => {
          if (Object.keys(pending.current).length === 0) {
            void historyOf(table.name, id).then(setHist)
          }
        })
      }
      // 势力改名：引用处（别的势力的盟友/敌对、人物的阵营）必须跟着改。
      // 不做这一步的后果不是「看着别扭」—— 关系图上那条线直接消失，自检也看不出
      // 少了一条边，因为它只比名字在不在表里。
      if (table.name === 'factions' && prev && typeof changes.name === 'string') {
        const beforeName = String(prev.name ?? '').trim()
        const afterName = String(changes.name).trim()
        const pid = Number(prev.projectId ?? 0)
        if (pid && beforeName && afterName && beforeName !== afterName) {
          try {
            const hit = await cascadeFactionRename(pid, beforeName, afterName)
            const places = hit.factions + hit.characters
            if (places > 0) {
              toast(`「${beforeName}」→「${afterName}」：已同步 ${places} 处引用（${hit.relations} 条关系）`)
            }
          } catch (err) {
            noteError(err, 'setting-faction-rename')
            toast('改名存下了，但同步别处的引用失败 —— 去「势力」看一眼盟友/敌对里还有没有旧名字', 'error')
          }
        }
      }
      // 改了盟友/敌对的名单：id 锚要跟着重算，不然关系图按 id 优先时会漏边
      if (table.name === 'factions' && ('allies' in changes || 'enemies' in changes)) {
        void syncFactionIds(id).catch((err) => noteError(err, 'setting-faction-sync-ids'))
      }
      if (Object.keys(pending.current).length === 0) dirty.current = false
    } catch (err) {
      pending.current = { ...changes, ...pending.current }
      markSaveError(table.name, id)
      noteError(err, `setting-save:${table.name}`)
      if (!warned.current) {
        warned.current = true
        toast('这一条没存进本机，改动还在', 'error', {
          label: '重试',
          run: () => {
            warned.current = false
            void flush.current()
          },
        })
      }
    }
  }
  flush.current = commit

  /**
   * 外部写库后把草稿作废（合并 / 历史回滚都走这里）。
   * 不做这一步的实测后果：合并把「被并那条的定义」写进备注，350ms 内面板里的旧草稿
   * 又把 name / aliases / note 原样写回 —— 库里少了一条，信息也没进备注，一句话都不报。
   */
  useEffect(() => {
    if (row.id == null) return
    const id = row.id
    return onDiscardDraft(table.name, id, () => {
      window.clearTimeout(timer.current)
      pending.current = {}
      dirty.current = false
      clearSaveState(table.name, id)
      void table.get(id).then((fresh) => {
        if (fresh) setDraft(fresh as T)
      })
    })
  }, [row.id, table])

  useEffect(() => {
    const flushNow = () => void flush.current()
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushNow()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', flushNow)
    window.addEventListener('beforeunload', flushNow)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', flushNow)
      window.removeEventListener('beforeunload', flushNow)
      window.clearTimeout(timer.current)
      flushNow()
      window.setTimeout(() => clearSaveState(table.name, row.id), 1000)
    }
  }, [])

  // 新建一条后把光标送进第一个输入框：别让人自己找
  useEffect(() => {
    if (focusSignal <= 0) return
    const el = boxRef.current?.querySelector<HTMLElement>('input, textarea, select')
    el?.focus()
  }, [focusSignal])

  // 历史只在换条目时读一次：改一次字段就重查一遍会让右栏一直闪
  useEffect(() => {
    if (row.id == null) return
    let on = true
    void historyOf(table.name, row.id).then((h) => {
      if (on) setHist(h)
    })
    return () => {
      on = false
    }
  }, [row.id, table.name])

  const patch = (key: string, val: unknown) => {
    if (readOnly) return
    const next = isVolumeKey(key) ? clampVolume(val) : val
    const blocked = guard?.(key, next)
    if (blocked) {
      toast(blocked, 'error')
      // 只回滚被拦的这一格：整行 setDraft(row) 会把同一次编辑里别的已改字段
      // 一起退回库里的旧值（屏上退回去、pending 还在，350ms 后又被写回来，看着像丢字）
      const back = (row as unknown as Record<string, unknown>)[key] ?? null
      setDraft((d) => (d ? ({ ...d, [key]: back } as T) : d))
      const { [key]: _blocked, ...rest } = pending.current
      pending.current = rest
      return
    }
    setDraft((d) => ({ ...d, [key]: next }) as T)
    pending.current = { ...pending.current, [key]: next }
    dirty.current = true
    markSaving(table.name, row.id)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void flush.current(), 350)
  }

  const rec = draft as unknown as Record<string, unknown>
  const title = String(rec[titleKey] ?? '')
  // 「改于」只在没有保存状态时显示（保存状态本身已带 hh:mm，两个时间并排是噪音）
  const editedAt = Number(rec.updatedAt ?? 0)
  /** 空 = '' / null / 空数组（tags 清空后是 []，不是 ''） */
  const blank = (v: unknown) => (Array.isArray(v) ? v.length === 0 : v == null || String(v).trim() === '')
  const shownFields = onlyFilled ? fields.filter((f) => f.key === titleKey || !blank(rec[f.key])) : fields
  const hiddenCount = seenHiddenCount(fields, shownFields, titleKey)
  const allHist = hist ?? []
  /** 引用章超过 24 章时默认只铺 24 个，避免把详情顶到两屏；需要时一键摊开 */
  const [allRefs, setAllRefs] = useState(false)
  const histActors = actorsOf(allHist)
  const histView = filterByActor(allHist, histActor)

  return (
    <div ref={boxRef} className="rounded-xl border border-line bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-semibold text-ink">
            {title || <span className="font-normal text-ink-soft/85">未命名</span>}
          </span>
          {label.text && (
            <span aria-live="polite" className={`text-small tabular-nums ${toneClass(label.tone)}`}>
              {label.text}
            </span>
          )}
          {!label.text && editedAt > 0 && (
            <span className="text-small tabular-nums text-ink-soft/85" title={new Date(editedAt).toLocaleString('zh-CN', { hour12: false })}>
              改于 {fmtWhen(editedAt)}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {!readOnly && onDuplicate && (
            <button
              type="button"
              data-testid="nf-set-duplicate"
              onClick={onDuplicate}
              title="照着这条复制一条：名字后面加「（副本）」，改完就是另一条（同族功法、同门弟子这类最常用）"
              className="inline-flex h-7 items-center rounded-md border border-line px-2 text-small text-ink-soft hover:border-brand/40 hover:text-brand"
            >
              复制
            </button>
          )}
          <button
            type="button"
            data-testid="nf-set-fields-only-filled"
            aria-pressed={onlyFilled}
            onClick={() => setOnlyFilled((v) => !v)}
            title="只看已经填过的字段；空字段收起来，随时能切回全部"
            className={`inline-flex h-7 items-center rounded-md border px-2 text-small ${
              onlyFilled ? 'border-brand/40 bg-brand/8 text-brand' : 'border-line text-ink-soft hover:text-ink'
            }`}
          >
            {onlyFilled ? '只看已填' : '全部字段'}
          </button>

        </div>
      </div>

      <div data-testid="nf-set-detail" className="space-y-3 p-4">
        {shownFields.map((f) => {
          const labelId = `${uid}-${f.key}`
          return (
            <div key={f.key} data-testid="nf-set-field" data-field={f.key} className="group">
              {/* 三级字号的最下一级：12.5 + 字重 600 + 一点字距，和块标题（13）拉开（P1-B4） */}
              <span id={labelId} className="mb-1 block text-small font-medium tracking-[0.01em] text-ink-soft">
                {f.label}
              </span>
              {renderField(
                f,
                rec[f.key],
                (v) => patch(f.key, v),
                labelId,
                readOnly,
                // 只有第一个字段是 text 才接管焦点
                title,
              )}
              {/* L-12：原来 hint 是 max-height 0→160px 的一段动画，点进某个字段，
                  下面五个字段整体下移 160px，正在看的那一格直接跳出去。
                  现在常驻两行（line-clamp-2）不再展开：不重排、不跳动，
                  长句子的全文挂 title，鼠标停一下就看得见。 */}
              {f.hint && (
                <p
                  data-testid="nf-set-hint"
                  title={f.hint}
                  className="mt-1 line-clamp-2 text-small leading-relaxed text-ink-soft/85"
                >
                  {f.hint}
                </p>
              )}
            </div>
          )
        })}
        {hiddenCount > 0 && (
          <button
            type="button"
            data-testid="nf-set-show-empty"
            onClick={() => setOnlyFilled(false)}
            className="w-full rounded-lg border border-dashed border-line px-2 py-1.5 text-small text-ink-soft transition-colors hover:border-brand/40 hover:text-brand"
          >
            还有 {hiddenCount} 个空字段 · 点开填
          </button>
        )}

          <div className="flex items-center justify-between gap-2 border-t border-line/70 pt-2 text-small">
            <button
              type="button"
              onClick={() => onPickSibling(-1)}
              title="上一条（↑）"
              aria-label="上一条"
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-ink-soft hover:bg-paper-deep hover:text-ink"
            >
              ← 上一条
            </button>
            <span className="text-small text-ink-soft/85">↑ ↓ 也能翻</span>
            <button
              type="button"
              onClick={() => onPickSibling(1)}
              title="下一条（↓）"
              aria-label="下一条"
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-ink-soft hover:bg-paper-deep hover:text-ink"
            >
              下一条 →
            </button>
          </div>

          {snippets.length > 0 && (
          <div
            data-testid="nf-set-snippet"
            className="rounded-lg border border-brand/20 bg-brand/5 px-2.5 py-1.5 text-small leading-relaxed text-ink-soft"
          >
            {snippets.map((s) => (
              <div key={s.key} className="truncate">
                <span className="text-ink-soft/85">{s.label}：</span>
                <Highlight text={s.text} q={query ?? ''} />
              </div>
            ))}
          </div>
        )}

        {detailNote?.(draft)}
        {aside}

        {/* 引用：这条设定到底在正文里用过没有（B3-3） */}
        {refs && (
          <div className="rounded-lg border border-line/70 bg-paper/40 px-2.5 py-2">
            <div className="mb-1 flex items-baseline justify-between gap-2">
              <span className="text-h3 font-semibold text-ink-soft">
                正文引用
                <span className="ml-1 tabular-nums text-ink-soft/85">
                  {refs.chapters ? `${refs.chapters} 章 · 共 ${refs.total} 次` : '还没出现过'}
                </span>
              </span>
              {refs.firstIndex != null && <span className="text-small tabular-nums text-ink-soft/85">首现第 {refs.firstIndex} 章</span>}
            </div>
            {refs.chapters ? (
              <div className="flex flex-wrap items-center gap-1">
                {(allRefs ? refs.hits : refs.hits.slice(0, 24)).map((h) => (
                  <button
                    key={h.chapterId}
                    type="button"
                    data-testid="nf-set-ref-chapter"
                    onClick={() => onOpenChapter?.(h.chapterIndex, title)}
                    title={`第 ${h.chapterIndex} 章出现 ${h.count} 次，点开回正文`}
                    className="rounded border border-line px-1.5 py-0.5 text-small tabular-nums text-ink-soft hover:border-brand/40 hover:text-brand"
                  >
                    {h.chapterIndex}
                  </button>
                ))}
                {refs.hits.length > 24 && (
                  <button
                    type="button"
                    data-testid="nf-set-refs-all"
                    onClick={() => setAllRefs((v) => !v)}
                    className="rounded border border-dashed border-line px-1.5 py-0.5 text-small text-ink-soft hover:border-brand/40 hover:text-brand"
                  >
                    {allRefs ? '只看前 24 章' : `…还有 ${refs.hits.length - 24} 章 · 展开`}
                  </button>
                )}
              </div>
            ) : (
              <p className="text-small leading-relaxed text-ink-soft/85">
                正文里一次都没出现。要么找一章把它写进去，要么删掉——留着只会让设定表越来越不像自己的书。
              </p>
            )}
          </div>
        )}

        {/* 势力卡（U-9）：宣发用的图，导出的是图不是截图，跟主题/密度无关 */}
        {table.name === 'factions' && (
          <div className="flex justify-end">
            <button
              type="button"
              data-testid="nf-card-faction"
              onClick={() => {
                void exportCard(factionCard('', row as unknown as Record<string, unknown>)).catch(() =>
                  toast('导出失败：这台机器不让画布出图', 'error'),
                )
              }}
              className="rounded-md border border-line px-2 py-0.5 text-small text-ink-soft hover:border-brand/40 hover:text-brand"
            >
              导出势力卡
            </button>
          </div>
        )}

        {/* 历史：只留最近 20 版，够退回「改坏之前」那一下（B3-8）；每版可展开左右对照（U-8） */}
        {hist && hist.length > 0 && (
          <details
            className="rounded-lg border border-line/70 bg-paper/40 px-2.5 py-2"
            onToggle={(e) => {
              // 收起时把对比也收掉，免得下次打开一进来就挂着上一版的对照
              if (!(e.currentTarget as HTMLDetailsElement).open) setHistDiff(null)
            }}
          >
            <summary className="cursor-pointer text-small text-ink-soft">
              改动历史 <span className="tabular-nums text-ink-soft/85">{hist.length} 版</span>
              {histActors.length > 1 && (
                <span className="text-ink-soft/85"> · {histActors.length} 个人动过</span>
              )}
            </summary>
            {/* 只有一个人动过时不放筛条：一个「全部 / 全部」的两选一没有信息 */}
            {histActors.length > 1 && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1" data-testid="nf-hist-actors">
                <button
                  type="button"
                  aria-pressed={!histActor}
                  onClick={() => setHistActor('')}
                  className={`inline-flex h-6 items-center rounded-md border px-1.5 text-small ${
                    !histActor ? 'border-brand/40 bg-brand/8 text-brand' : 'border-line text-ink-soft hover:text-ink'
                  }`}
                >
                  全部 <span className="ml-1 tabular-nums opacity-80">{hist.length}</span>
                </button>
                {histActors.map((a) => (
                  <button
                    key={a.actor}
                    type="button"
                    data-testid="nf-hist-actor"
                    data-actor={a.actor}
                    aria-pressed={histActor === a.actor}
                    onClick={() => setHistActor((cur) => (cur === a.actor ? '' : a.actor))}
                    className={`inline-flex h-6 items-center rounded-md border px-1.5 text-small ${
                      histActor === a.actor
                        ? 'border-brand/40 bg-brand/8 text-brand'
                        : 'border-line text-ink-soft hover:text-ink'
                    }`}
                  >
                    {a.actor} <span className="ml-1 tabular-nums opacity-80">{a.n}</span>
                  </button>
                ))}
              </div>
            )}
            <ul className="mt-1.5 space-y-1">
              {(histAll ? histView : histView.slice(0, 6)).map((h) => {
                const lines = histDiff === h.id ? diffLines(h.before, h.after, h.fields) : []
                return (
                  <li key={h.id} className="rounded-md px-0.5 py-0.5">
                    <div className="flex items-baseline gap-2 text-small leading-relaxed text-ink-soft">
                      <span className="tabular-nums text-ink-soft/85">
                        {new Date(h.at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}
                      </span>
                      <span className="min-w-0 flex-1 truncate" title={h.fields.map(diffLabel).join('、')}>
                        {h.action}
                        {h.fields.length ? ` · ${h.fields.map(diffLabel).slice(0, 3).join('、')}${h.fields.length > 3 ? '…' : ''}` : ''}
                        <span className="text-ink-soft/85"> · {h.actor}</span>
                      </span>
                      <button
                        type="button"
                        data-testid="nf-hist-diff-toggle"
                        aria-expanded={histDiff === h.id}
                        onClick={() => setHistDiff((cur) => (cur === h.id ? null : (h.id as number)))}
                        className="shrink-0 rounded border border-line px-1.5 text-small text-ink-soft hover:border-brand/40 hover:text-brand"
                      >
                        {histDiff === h.id ? '收起' : '对比'}
                      </button>
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await rollbackTo(h.id, table.name)
                            if (!ok) return toast('这一版没有可回滚的内容', 'error')
                            // 回滚是绕过面板直接写库的：面板里那份草稿必须跟着作废，否则下一笔输入就把回滚冲掉
                            if (row.id != null) discardDraft(table.name, row.id)
                            const fresh = row.id != null ? await historyOf(table.name, row.id) : []
                            setHist(fresh)
                            setHistDiff(null)
                            toast('已退回这一版', 'ok')
                          }}
                          className="shrink-0 text-brand hover:underline"
                        >
                          退回这版
                        </button>
                      )}
                    </div>
                    {histDiff === h.id && <SettingHistoryDiff lines={lines} />}
                  </li>
                )
              })}
            </ul>
            {histView.length > 6 && (
              <button
                type="button"
                data-testid="nf-hist-more"
                onClick={() => setHistAll((v) => !v)}
                className="mt-1 text-small text-ink-soft underline decoration-line underline-offset-2 hover:text-ink"
              >
                {histAll ? '只看最近 6 版' : `再看更早的 ${histView.length - 6} 版`}
              </button>
            )}
            {histActor && histView.length === 0 && (
              <p className="mt-1 text-small text-ink-soft/85">这个人在这一条上没有留过版本。</p>
            )}
          </details>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-2">
        <span className="text-small text-ink-soft">改动 350ms 后自动落库</span>
        {!readOnly && (
          <ConfirmButton
            onConfirm={async () => {
              if (row.id == null) return
              clearSaveState(table.name, row.id)
              await onDeleted()
            }}
            // 一页十几个删除，读屏念出来全是「×」——带上条目名（P1-B3）
            itemName={title || '未命名'}
            // 删之前先说清代价：正文里被引用过的话，删了随查就断（批次六 #8）
            title={
              refs?.total
                ? `删除「${title || '未命名'}」？正文里 ${refs.total} 处引用会随之失效（回收站可恢复 7 天）`
                : '删除这一条？（可在回收站恢复 7 天）'
            }
            confirmText={refs?.total ? `确认删除（被引 ${refs.total} 处）` : '确认删除'}
            className="inline-flex h-8 items-center rounded-md px-2.5 text-small text-ink-soft/85 hover:bg-danger-bg hover:text-danger-ink"
            confirmClassName="inline-flex h-8 items-center rounded-md bg-danger-bg px-2.5 text-small font-medium text-danger-ink hover:bg-danger-bg-strong"
          >
            删除
          </ConfirmButton>
        )}
      </div>
    </div>
  )
}

/* ---------------- CSV ---------------- */

/** 只用得上的那点 CSV：引号、双引号转义、换行。别为导入一条设定拉一个库进来 */
function parseCsv(text: string): string[][] {
  const out: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"'
          i++
        } else quoted = false
      } else cell += c
      continue
    }
    if (c === '"') quoted = true
    else if (c === ',') {
      row.push(cell)
      cell = ''
    } else if (c === '\n') {
      row.push(cell)
      out.push(row)
      row = []
      cell = ''
    } else if (c !== '\r') cell += c
  }
  if (cell || row.length) {
    row.push(cell)
    out.push(row)
  }
  return out.filter((r) => r.some((c) => c.trim()))
}

/** 字符串进库前按字段类型转一次；转不了就给 null，别把「abc」写进卷次 */
function coerceField(f: FieldDef, raw: unknown): unknown {
  if (raw == null) return undefined
  if (Array.isArray(raw)) return raw.map((x) => String(x)).filter(Boolean)
  const s = String(raw).trim()
  switch (f.type) {
    case 'number':
    case 'chapter': {
      if (s === '') return null
      // 从 Excel / 文档粘过来常带千分位（1,200 / 12，000）和全角空格；
      // 直接 Number() 得到 NaN，整列会静默变成 null —— 作家以为写进去了，其实没有
      const clean = s.replace(/[,_，\s]/g, '')
      const n = Number(clean)
      if (!Number.isFinite(n)) return null
      return f.type === 'chapter' ? clampVolume(clean) : n
    }
    case 'tags':
      return s ? s.split(/[|,、;；]/).map((x) => x.trim()).filter(Boolean) : []
    case 'checkbox':
      return /^(1|是|true|yes|对|要有)$/i.test(s)
    default:
      return s
  }
}

/** 时间戳转「14:21」或「12-25 14:21」：今天的只显时分，跨天加上月日 */
function fmtWhen(ts: number): string {
  const two = (n: number) => String(n).padStart(2, '0')
  const d = new Date(ts)
  const now = new Date()
  const hm = `${two(d.getHours())}:${two(d.getMinutes())}`
  return d.toDateString() === now.toDateString() ? hm : `${two(d.getMonth() + 1)}-${two(d.getDate())} ${hm}`
}

/* ---------------- 工作台 ---------------- */

/**
 * 每个表上次看的「类型 / 卷次」（A4）。
 *
 * 设定页一栏一个 Workbench，切栏就是重新挂载：以前切去势力再回来，
 * 名词表刚筛好的「类型=宗门」没了，人得再点一遍。只记这两个稳定维度：
 * 快筛（未引用 / 备查）是从自检或深链点进来的临时视角，记住它反而会把人锁死在半张表里。
 */
const viewKeyOf = (name: string) => `nf:setting-view:${name}`

function readView(name: string): { type?: string; vol?: string } {
  try {
    const raw = localStorage.getItem(viewKeyOf(name))
    if (!raw) return {}
    const v = JSON.parse(raw) as { type?: unknown; vol?: unknown }
    return {
      type: typeof v.type === 'string' ? v.type : undefined,
      vol: typeof v.vol === 'string' ? v.vol : undefined,
    }
  } catch {
    return {}
  }
}

/** 导入计划里的 1 行：解析后的数据 + 它跟库里哪条重名 */
interface ImportRow {
  key: string
  data: Record<string, unknown>
  /** 库里已有同名的行 id；null = 新增 */
  dupId: number | null
}

/** 导入预览：先给人看清「新增多少、重名多少、跳过多少」，再决定写不写 */
interface ImportPlan {
  rows: ImportRow[]
  skipped: number
  fileName: string
  /** 重名的怎么处理：跳过（默认）或覆盖 */
  overwrite: boolean
  /** 表里认不出来的列名：以前静默吞掉，现在在预览里说出来 */
  ignored: string[]
}

export function SettingWorkbench<T extends RowLike>({
  config,
  readOnly,
  initialQuick,
  initialQuery,
  initialId,
  projectId,
  onStateChange,
  refs,
  unused,
  onOpenChapter,
}: {
  config: WorkbenchConfig<T>
  readOnly: boolean
  /** 取素材要按项目取（内置库是全局，本项目素材卡是这台的） */
  projectId: number
  initialQuick?: string
  initialQuery?: string
  initialId?: number | null
  /** 把「当前筛选 / 搜索 / 选中」写回地址栏，刷新与分享才对得上 */
  onStateChange?: (s: { quick: QuickKey | string; q: string; id: number | null }) => void
  /** 这一栏的引用概况（B3-1）：给了才显示「引N」和「未引用」快筛 */
  refs?: Map<ID, RefSummary>
  /** 引用为 0 的条目 id；索引没建好时不传，避免把整栏都标成「未引用」 */
  unused?: Set<ID>
  /** 点章号回正文（B3-4） */
  onOpenChapter?: (chapterIndex: number, term: string) => void
}) {
  const { rows, fields, titleKey, table } = config
  const [query, setQuery] = useState(initialQuery ?? '')
  const savedView = useRef<{ type?: string; vol?: string }>()
  if (!savedView.current) savedView.current = readView(table.name)
  const [typeVal, setTypeVal] = useState(savedView.current!.type ?? '')
  const [quick, setQuick] = useState<string>(initialQuick ?? 'all')
  const [density, setDensity] = useState<Density>(() => {
    const v = localStorage.getItem(DENSITY_KEY)
    // 老机器上可能还留着 'tight'（上一版的三档），读到时落回宽松，不报错
    return v === 'compact' ? 'compact' : 'comfy'
  })
  const [selected, setSelected] = useState<number | null>(initialId ?? null)
  const [sort, setSort] = useState<SortKey>(() => {
    const v = localStorage.getItem(SORT_KEY)
    return SORT_ORDER.includes(v as SortKey) ? (v as SortKey) : 'order'
  })
  const [focusSignal, setFocusSignal] = useState(0)
  const [picked, setPicked] = useState<Set<number>>(new Set())
  /** D-10：批量清空是「误选一次清 12 条正文」的操作，先选字段再确认，不直接执行 */
  const [clearPending, setClearPending] = useState('')
  const [anchor, setAnchor] = useState<number | null>(null)
  /** 最近一次删除（单条或一批）的回收站 id：Ctrl+Z 撤销用 */
  const lastTrash = useRef<ID[] | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const importRef = useRef<HTMLInputElement>(null)
  const detailRef = useRef<HTMLDivElement>(null)
  /** 最后碰过的那个字段：取素材要插进它末尾，插错格比插不进去更烦 */
  const lastField = useRef<{ key: string; el: HTMLElement } | null>(null)
  const [lastFieldKey, setLastFieldKey] = useState('')
  const lastFieldLabel = fields.find((f) => f.key === lastFieldKey)?.label ?? null
  const [imp, setImp] = useState<ImportPlan | null>(null)
  const [cap, setCap] = useState(WINDOW_INIT)
  /** 卷次视图（第 7 批 #4）：'' = 全部卷，'none' = 未标卷，'3' = 第 3 卷 */
  const [volView, setVolView] = useState(savedView.current!.vol ?? '')
  // 记住这一栏的类型 / 卷次筛选（挂载与改动时各写一次，幂等）：下次切回来还是这张表的状态
  useEffect(() => {
    try {
      localStorage.setItem(viewKeyOf(table.name), JSON.stringify({ type: typeVal, vol: volView }))
    } catch {
      /* 隐私模式写不了就只是不记，筛选本身不受影响 */
    }
  }, [table.name, typeVal, volView])

  /** 本次会话改过哪些条（第 7 批 #9）：详情存进去一次就记一条，浮条据此出现 */
  const [sessionEdits, setSessionEdits] = useState<Set<number>>(new Set())
  /** 按序分卷的「每卷几条」（第 7 批 #6） */
  const [splitPer, setSplitPer] = useState(5)
  
  /**
   * 把选中行滚进列表可视区（P0-2）。
   *
   * 自检跳转、键盘 ↑↓、外部带 id 进来都走这一条：以前从自检点进来，
   * 右栏展开了、左列还停在第 1 条 —— 选中的那条在第 45 条，屏幕上根本看不见。
   * 只动列表自己的 scrollTop：scrollIntoView 会顺带把整页带走。
   */
  const revealRow = (id: number) => {
    /**
     * center=true：这次换选中，把行放到列表正中；
     * center=false：只做「最小移动」——行被挡在框外才推 4px 进去。
     * 分两种是因为第二次调用（下一帧 / 160ms 后）只为纠偏：
     * 行高、滚动条宽要等数据与字体都落定才准，第一帧算出来的位置常常差几像素，
     * 最后一行就会露一小截在框外（审查 P0-2 的实测就是这样）。
     */
    const place = (center: boolean) => {
      const box = listRef.current
      if (!box) return
      const el = box.querySelector<HTMLElement>(`[data-row-id="${id}"]`)
      if (!el) return
      const br = box.getBoundingClientRect()
      const er = el.getBoundingClientRect()
      if (center) {
        if (er.top >= br.top && er.bottom <= br.bottom) return
        box.scrollTop += er.top - br.top - (br.height - er.height) / 2
        return
      }
      if (er.top >= br.top && er.bottom <= br.bottom) return
      box.scrollTop += er.bottom > br.bottom ? er.bottom - br.bottom + 4 : er.top - br.top - 4
    }
    place(true)
    requestAnimationFrame(() => place(false))
    window.setTimeout(() => place(false), 160)
  }
  useEffect(() => {
    if (selected != null) revealRow(selected)
  }, [selected]) // eslint-disable-line react-hooks/exhaustive-deps
  const hasVolume = fields.some((f) => f.key === 'revealVolume')
  /** 各卷各有多少条：下拉里直接写出来，省得挨个卷点一遍才知道哪有东西 */
  const volTally = useMemo(() => countByVolume(rows), [rows])
  const q = query.trim().toLowerCase()

  const textOf = (r: T): string => {
    const rec = r as unknown as Record<string, unknown>
    return fields
      .map((f) => {
        const v = rec[f.key]
        return Array.isArray(v) ? v.join(' ') : String(v ?? '')
      })
      .join(' ')
      .toLowerCase()
  }

  const required = config.requiredKeys ?? [titleKey]
  /** 搜索条款（多词 / 排除 / 字段:值）。字段表就是当前这栏的 fields */
  const clauses = useMemo(
    () => parseQuery(query, fields.map((f) => ({ key: f.key, label: f.label }))),
    [query, fields],
  )
  const hl = highlightOf(clauses)
  const visible = useMemo(() => {
    /**
     * 排序只影响「看」，不动库里的 order：
     * 「按卷次」是临时换个角度查漏，不能顺手把作者手排的次序重写一遍。
     */
    const bySort = (a: T, b: T): number => {
      switch (sort) {
        case 'recent':
          return Number(b.updatedAt ?? 0) - Number(a.updatedAt ?? 0) || sortKey(a) - sortKey(b)
        case 'name':
          return String((a as unknown as Record<string, unknown>)[titleKey] ?? '').localeCompare(
            String((b as unknown as Record<string, unknown>)[titleKey] ?? ''),
            'zh-Hans-CN',
          )
        case 'volume': {
          const va = (a as unknown as Record<string, unknown>).revealVolume
          const vb = (b as unknown as Record<string, unknown>).revealVolume
          // 未标卷垫底：这个视角问的是「第 N 卷还差什么」，没标卷的不在这个问题里
          const na = va == null || va === '' ? Number.MAX_SAFE_INTEGER : Number(va)
          const nb = vb == null || vb === '' ? Number.MAX_SAFE_INTEGER : Number(vb)
          return na - nb || sortKey(a) - sortKey(b)
        }
        default:
          return sortKey(a) - sortKey(b)
      }
    }
    return [...rows]
      .sort(bySort)
      .filter((r) => {
        const rec = r as unknown as Record<string, unknown>
        if (config.typeFilter && typeVal && String(rec[config.typeFilter.key] ?? '') !== typeVal) return false
        if (quick === 'no-volume' && rec.revealVolume != null) return false
        if (quick === 'unnamed' && String(rec[titleKey] ?? '').trim()) return false
        if (quick === 'recent') {
          if (Date.now() - Number(rec.updatedAt ?? 0) >= 86400000) return false
        }
        if (quick === 'missing') {
          if (!required.every((k) => String(rec[k] ?? '').trim())) return false
        }
        if (quick === 'unused') {
          if (r.id == null || !unused?.has(r.id)) return false
        }
        if (quick === 'session') {
          if (r.id == null || !sessionEdits.has(r.id)) return false
        }
        // 设定状态（v26）：备查 / 废弃不进「未引用 / 未标卷」清单，但作者要能单独看它们
        if (quick === 'archive' && rec.lifecycle !== '备查') return false
        if (quick === 'retired' && rec.lifecycle !== '废弃') return false
        if (volView === 'none' && rec.revealVolume != null) return false
        if (volView && volView !== 'none' && String(rec.revealVolume ?? '') !== volView) return false
        const extra = config.quickExtras?.find((x) => x.key === quick)
        if (extra && !extra.test(rec)) return false
        if (clauses.length) {
          // 字段条款只在那一个字段里找；整行条款走 textOf
          const getText = (key?: string) => {
            const rec = r as unknown as Record<string, unknown>
            if (!key) return textOf(r)
            const v = rec[key]
            return (Array.isArray(v) ? v.join(' ') : String(v ?? '')).toLowerCase()
          }
          if (!matchClauses(getText, clauses)) return false
        }
        return true
      })
  }, [rows, typeVal, quick, clauses, volView, sessionEdits, config.typeFilter, config.quickExtras, required, titleKey, fields, unused, sort, refs])

  /**
   * 渲染哪一段。三个数取最大：当前窗口、选中行的位置、URL 带来的行。
   *
   * 选中行必须落在已渲染段里 —— 否则键盘按到第 200 条、或从自检跳进来，
   * 那一行根本没进 DOM，revealRow 找不到元素，屏幕上什么都不会动。
   */
  const selIdx = selected == null ? -1 : visible.findIndex((r) => r.id === selected)
  const urlIdx = initialId == null ? -1 : visible.findIndex((r) => r.id === initialId)
  const windowed = visible.length > WINDOW_MIN
  const shown = windowed ? Math.min(visible.length, Math.max(cap, selIdx + 1, urlIdx + 1)) : visible.length
  const renderRows = shown < visible.length ? visible.slice(0, shown) : visible

  /** 换搜索词 / 换筛选 = 换一批结果，窗口回到首屏（否则新结果只剩两行） */
  useEffect(() => {
    setCap(WINDOW_INIT)
  }, [q, quick])

  /** 选中的行被删 / 被筛掉时，回落到第一条可见行：右栏不该留一个已经不在的人 */
  useEffect(() => {
    if (selected != null && visible.some((r) => r.id === selected)) return
    setSelected(visible[0]?.id ?? null)
  }, [visible, selected])

  useEffect(() => {
    onStateChange?.({ quick, q, id: selected })
  }, [quick, q, selected]) // eslint-disable-line react-hooks/exhaustive-deps

  const cycleDensity = () => {
    const next = DENSITY_ORDER[(DENSITY_ORDER.indexOf(density) + 1) % DENSITY_ORDER.length]
    setDensity(next)
    localStorage.setItem(DENSITY_KEY, next)
  }

  /** 排序也是本机偏好：同一本书下次打开还是这个看法 */
  const cycleSort = () => {
    const next = SORT_ORDER[(SORT_ORDER.indexOf(sort) + 1) % SORT_ORDER.length]
    setSort(next)
    localStorage.setItem(SORT_KEY, next)
  }

  const add = async (focus = true) => {
    if (readOnly) return
    const row = config.makeDefault(rows)
    const id = await table.add(row as T)
    setQuery('')
    setQuick('all')
    setTypeVal('')
    setSelected(id as number)
    if (focus) setFocusSignal((n) => n + 1)
  }

  /**
   * 复制一条（U-新增）：作家最常做的不是「从空白想一条」，而是「照着这条改个变体」——
   * 同族功法、同门弟子、同类型势力。以前只能在列表里加一条再逐字段抄。
   *
   * gid 必须删掉：它是跨设备身份，复制时带过去就是两行同一个身份，同步会互相覆盖。
   * id 也不带：那是本机行号，由库重新分配。
   */
  const duplicate = async (row: T) => {
    if (readOnly || row.id == null) return
    const rec = { ...(row as unknown as Record<string, unknown>) }
    delete rec.id
    delete rec.gid
    const base = String(rec[titleKey] ?? '').trim()
    rec[titleKey] = base ? `${base}（副本）` : '副本'
    rec.createdAt = Date.now()
    rec.updatedAt = Date.now()
    const id = (await table.add(rec as unknown as T)) as number
    // 与导入/新建同一口径：新行也留一版，删掉之后历史里还看得见原文
    void recordHistory(table.name, {}, { ...rec, id }, '复制')
    setQuery('')
    setQuick('all')
    if (config.typeFilter) setTypeVal('')
    setSelected(id)
    setFocusSignal((n) => n + 1)
    toast(`已复制「${base || '未命名'}」：改名与内容后就是另一条`, 'ok')
  }

  const remove = async (row: T) => {
    if (readOnly || row.id == null) return
    const label = String((row as unknown as Record<string, unknown>)[titleKey] ?? '')
    const id = await trashSetting(table.name as SettingTableName, row)
    if (id == null) return
    // 删了也要留一版：回收站清空之后，历史是唯一还能看见原文的地方
    void recordHistory(table.name, row as unknown as Record<string, unknown>, {}, '删除')
    lastTrash.current = [id]
    toast(`已把「${label || '这一条'}」移入回收站`, 'ok', {
      label: '撤销',
      run: () => {
        lastTrash.current = null
        void restoreSetting(id).then((tbl) => {
          if (tbl) toast('已恢复', 'ok')
        })
      },
    })
  }

  /** 列表键盘：↑↓ 选、空格多选、N 新建、D 切密度、Ctrl+Z 撤销删除 */
  const onListKey = (e: React.KeyboardEvent) => {
    const el = e.target as HTMLElement
    const tag = el.tagName.toLowerCase()
    if (tag === 'input' || tag === 'textarea' || el.isContentEditable) return
    const idx = visible.findIndex((r) => r.id === selected)
    if (e.key === 'ArrowDown' || e.key === 'j') {
      e.preventDefault()
      setSelected(visible[Math.min(visible.length - 1, idx + 1)]?.id ?? null)
    } else if (e.key === 'ArrowUp' || e.key === 'k') {
      e.preventDefault()
      setSelected(visible[Math.max(0, idx - 1)]?.id ?? null)
    } else if (e.key === 'End') {
      e.preventDefault()
      setSelected(visible[visible.length - 1]?.id ?? null)
    } else if (e.key === 'Home') {
      e.preventDefault()
      setSelected(visible[0]?.id ?? null)
    } else if (e.key === ' ') {
      if (selected == null) return
      e.preventDefault()
      setPicked((prev) => {
        const next = new Set(prev)
        if (next.has(selected)) next.delete(selected)
        else next.add(selected)
        return next
      })
      setAnchor(selected)
    } else if (e.key.toLowerCase() === 'd' && !e.metaKey && !e.ctrlKey) {
      e.preventDefault()
      cycleDensity()
    } else if (e.key.toLowerCase() === 'n' && !e.metaKey && !e.ctrlKey) {
      e.preventDefault()
      void add()
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      const ids = lastTrash.current
      if (!ids || !ids.length) return
      e.preventDefault()
      lastTrash.current = null
      void undoTrash(ids)
    }
  }

  /** 窄窗口（<1180）详情在列表下面：选完一行顺手把它顶进视口，省一次手工滚动 */
  const revealDetail = () => {
    if (window.innerWidth >= STACK_BREAKPOINT) return
    requestAnimationFrame(() => detailRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
  }

  /** Shift 连选：批量标卷前先选一段，不用点二十次 */
  const clickRow = (id: number, shift: boolean) => {
    if (shift && anchor != null) {
      const ids = visible.map((r) => r.id!)
      const a = ids.indexOf(anchor)
      const b = ids.indexOf(id)
      if (a >= 0 && b >= 0) {
        const [lo, hi] = a < b ? [a, b] : [b, a]
        setPicked((prev) => new Set([...prev, ...ids.slice(lo, hi + 1)]))
        setSelected(id)
        return
      }
    }
    setSelected(id)
    setAnchor(id)
    revealDetail()
  }

  const selectedRow = visible.find((r) => r.id === selected) ?? null

  /** 取素材落字：追加到「最后碰过那一格」的末尾，失败时明说原因（插错格比插不进去更烦） */
  const insertMaterial = (block: string) => {
    const f = lastField.current
    if (!f) {
      toast('先点一下要填的那一格，再取素材')
      return
    }
    if (!insertIntoField(f.el, block)) {
      toast('这一格的输入框没接住，换一格再试', 'error')
      return
    }
    setLastFieldKey(f.key)
  }
  const pickSibling = (dir: 1 | -1) => {
    const i = visible.findIndex((r) => r.id === selected)
    const next = visible[Math.min(visible.length - 1, Math.max(0, i + dir))]
    if (next) setSelected(next.id ?? null)
  }

  const selectedCount = picked.size

  /* 批量动作：只动选中的那几条，写完给一句话回执，不弹第二个确认框 */
  const pickedRows = () => rows.filter((r) => r.id != null && picked.has(r.id))

  /**
   * 批量改值：一次选中几十条，是最容易点错的地方。
   * 所以每一条都留一版历史，并给一次「撤销这批」——单条删除有的，批量也得有。
   */
  const batchApply = async (
    targets: T[],
    mutate: (row: T) => Record<string, unknown>,
    action: string,
    doneMsg: string,
  ) => {
    if (readOnly) return
    const undo: { id: number; prev: Record<string, unknown> }[] = []
    for (const r of targets) {
      if (r.id == null) continue
      const prev = (await table.get(r.id)) as unknown as Record<string, unknown> | undefined
      const changes = mutate(r)
      await table.update(r.id, { ...changes, updatedAt: Date.now() } as never)
      if (prev) undo.push({ id: r.id, prev })
      void recordHistory(table.name, prev ?? {}, { ...(prev ?? {}), ...changes }, action)
    }
    setPicked(new Set())
    toast(doneMsg, 'ok', undo.length ? { label: '撤销这批', run: () => void undoBatch(undo) } : undefined)
  }

  const undoBatch = async (undo: { id: number; prev: Record<string, unknown> }[]) => {
    let ok = 0
    for (const u of undo) {
      const cur = (await table.get(u.id)) as unknown as Record<string, unknown> | undefined
      if (!cur) continue
      const patch: Record<string, unknown> = { updatedAt: Date.now() }
      for (const k of Object.keys(u.prev)) {
        if (k === 'id' || k === 'gid' || k === 'createdAt' || k === 'updatedAt') continue
        patch[k] = u.prev[k]
      }
      await table.update(u.id, patch as never)
      void recordHistory(table.name, cur, { ...cur, ...patch }, '撤销批量')
      ok++
    }
    toast(`已撤销 ${ok} 条`, 'ok')
  }

  /**
   * 批量清空一格（P1-3）：一条条点开清空，清 40 条要点 80 下。
   * 空值按字段类型给（tags → []，数字 / 章号 → null，其余 → ''），
   * 与详情里手清一格的落库形状一致，读侧不用再判 undefined。
   */
  const batchClearField = async (key: string) => {
    if (readOnly) return
    const f = fields.find((x) => x.key === key)
    if (!f) return
    const empty = f.type === 'tags' ? [] : f.type === 'checkbox' ? false : f.type === 'number' || f.type === 'chapter' ? null : ''
    const targets = pickedRows()
    if (!targets.length) return
    await batchApply(targets, () => ({ [key]: empty }), `批量清空·${f.label}`, `已清空 ${targets.length} 条的「${f.label}」（可撤销这批）`)
  }

  /** 撤销删除（单条或多条）：从回收站恢复 */
  const undoTrash = async (ids: number[]) => {
    let ok = 0
    for (const id of ids) {
      const tbl = await restoreSetting(id)
      if (tbl) ok++
    }
    toast(ok ? `已恢复 ${ok} 条` : '恢复失败：回收站里已经找不到这几条了', ok ? 'ok' : 'error')
  }

  const batchSetVolume = async (v: number | null) => {
    if (readOnly) return
    const targets = pickedRows()
    await batchApply(
      targets,
      () => ({ revealVolume: v }),
      '批量标卷',
      v == null ? `已把 ${targets.length} 条改成「未标卷」` : `已把 ${targets.length} 条标到第 ${v} 卷`,
    )
  }

  /**
   * 按序分卷（第 7 批 #6）：选中的条目按列表顺序每 `splitPer` 条进一卷。
   * 顺序取 visible（作者眼睛看到的顺序），不是库顺序 —— 否则「前 5 条」跟屏幕上不是一回事。
   */
  const batchSplitVolumes = async () => {
    if (readOnly) return
    const targets = visible.filter((r) => r.id != null && picked.has(r.id))
    const per = Math.floor(Number(splitPer))
    const vs = splitVolumes(targets.length, per)
    if (!vs.length) {
      toast('每卷条数要 ≥ 1', 'error')
      return
    }
    let i = 0
    await batchApply(
      targets,
      () => ({ revealVolume: vs[i++] }),
      '按序分卷',
      `已按每卷 ${per} 条分到第 1–${vs[vs.length - 1]} 卷`,
    )
  }

  const batchSetType = async (t: string) => {
    if (readOnly || !config.typeFilter) return
    const key = config.typeFilter.key
    const targets = pickedRows()
    await batchApply(targets, () => ({ [key]: t }), '批量改类型', `已把 ${targets.length} 条改成「${t}」`)
  }

  const batchDelete = async () => {
    const targets = pickedRows()
    const ids: number[] = []
    for (const r of targets) {
      const id = await trashSetting(table.name as SettingTableName, r)
      if (id == null) continue
      ids.push(id)
      // 批量删了更要留一版：回收站只留 7 天，历史是最后一份原文
      void recordHistory(table.name, r as unknown as Record<string, unknown>, {}, '批量删除')
    }
    setPicked(new Set())
    lastTrash.current = ids.length ? ids : null
    toast(`已把 ${ids.length} 条移入回收站，7 天内都能恢复`, 'ok', ids.length ? { label: '撤销', run: () => void undoTrash(ids) } : undefined)
  }

  /** 落一个文件：链接要先进 DOM 再点，否则 Firefox / 老 WebView 根本不触发下载 */
  const saveFile = (fileName: string, text: string, mime: string) => {
    const url = URL.createObjectURL(new Blob([text], { type: mime }))
    const a = document.createElement('a')
    a.href = url
    a.download = fileName
    a.style.display = 'none'
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  /** 文件名用中文栏目名：作者拿到的是「名词表-选中 3 条.csv」，不是 terms-xxx.csv */
  const tabName = () => tabOfTable(table.name) ?? table.name

  /** 导出一批行为 CSV：批量导出与「导出这一卷清单」共用一份口径 */
  const exportRows = (targets: T[], name: string) => {
    const head = fields.map((f) => f.label)
    const lines = targets.map((r) => {
      const rec = r as unknown as Record<string, unknown>
      return fields.map((f) => {
        const v = rec[f.key]
        const s = Array.isArray(v) ? v.join('|') : String(v ?? '')
        return `"${s.replace(/"/g, '""')}"`
      })
    })
    // 带 BOM：Excel 打开中文 CSV 不乱码
    const csv = `\uFEFF${head.map((h) => `"${h}"`).join(',')}\n${lines.map((l) => l.join(',')).join('\n')}`
    saveFile(`${tabName()}-${name}.csv`, csv, 'text/csv;charset=utf-8')
  }

  /**
   * 导出一段设定稿（Markdown）：给编辑、合作作者、或者喂给 AI 查一致性。
   * CSV 是给表格用的，这一段是给人读的 —— 字段标题在前，空字段不占行。
   */
  const exportMarkdown = (targets: T[], name: string) => {
    const lines: string[] = [`# ${tabName()} · ${name}`, '']
    for (const r of targets) {
      const rec = r as unknown as Record<string, unknown>
      const title = String(rec[titleKey] ?? '').trim() || '未命名'
      lines.push(`## ${title}`, '')
      for (const f of fields) {
        if (f.key === titleKey) continue
        const v = rec[f.key]
        const s = (Array.isArray(v) ? v.join('、') : String(v ?? '')).replace(/\s+/g, ' ').trim()
        if (!s) continue
        lines.push(`- **${f.label}**：${s}`)
      }
      lines.push('')
    }
    saveFile(`${tabName()}-${name}.md`, lines.join('\n'), 'text/markdown;charset=utf-8')
  }

  const batchExport = () => {
    const targets = pickedRows()
    exportRows(targets, `选中 ${targets.length} 条`)
  }

  /** 导入模板（第 7 批 #5）：表头 + 一行示例，作者直接往里填 */
  const downloadTemplate = () => {
    saveFile(templateFileName(config.addLabel.replace(/^\+\s*/, '')), templateCsv(fields), 'text/csv;charset=utf-8')
  }

  /**
   * 合并两条：同一个东西被写了两遍（青云宗 / 青云剑宗），
   * 保留第一条，把别的名字收进别名、正文压进备注，其余进回收站。
   * 不做「智能同义判断」——合错了要能从回收站捞回来。
   */
  const mergePicked = async () => {
    if (readOnly) return
    const targets = visible.filter((r) => r.id != null && picked.has(r.id))
    if (targets.length < 2) return
    const hasAlias = fields.some((f) => f.key === 'aliases')
    const hasNote = fields.some((f) => f.key === 'note')
    if (!hasAlias && !hasNote) {
      toast('这一栏没有别名字段，合并会丢信息，先手动改吧', 'error')
      return
    }
    const [keep, ...rest] = targets
    const keepRec = keep as unknown as Record<string, unknown>
    const keepName = String(keepRec[titleKey] ?? '').trim()
    const aliases = new Set<string>(Array.isArray(keepRec.aliases) ? (keepRec.aliases as string[]) : [])
    let note = String(keepRec.note ?? '')
    for (const r of rest) {
      const rec = r as unknown as Record<string, unknown>
      const nm = String(rec[titleKey] ?? '').trim()
      if (nm && nm !== keepName) aliases.add(nm)
      const body = fields
        .filter((f) => f.type === 'textarea' && f.key !== 'note')
        .map((f) => String(rec[f.key] ?? '').trim())
        .filter(Boolean)
        .join('\n')
      if (body) note = `${note}${note ? '\n' : ''}【合并自「${nm || '未命名'}」】\n${body}`
      await trashSetting(table.name as SettingTableName, r)
    }
    const patch: Record<string, unknown> = {}
    if (hasAlias) patch.aliases = [...aliases].filter((a) => a && a !== keepName)
    if (hasNote) patch.note = note
    await table.update(keep.id!, { ...patch, updatedAt: Date.now() } as never)
    // 面板里那份旧草稿必须作废，否则它下一次 flush 会把刚才的别名与备注盖回去
    discardDraft(table.name, keep.id)
    setPicked(new Set())
    setSelected(keep.id!)
    toast(`已并成「${keepName || '未命名'}」，另外 ${rest.length} 条进了回收站`, 'ok')
  }

  /** 导入：CSV 表头写字段名（中文），JSON 写字段 key；认不出的列直接忽略，不猜 */
  const importFile = async (file: File) => {
    if (readOnly) return
    const text = (await file.text()).replace(/^\uFEFF/, '')
    const labelToKey = new Map(fields.map((f) => [f.label.replace(/[\s/]/g, ''), f.key]))
    const keySet = new Set(fields.map((f) => f.key))
    const byLabel = (raw: string) => labelToKey.get(raw.replace(/[\s/]/g, '')) ?? (keySet.has(raw) ? raw : null)

    let incoming: Record<string, unknown>[] = []
    let ignored: string[] = []
    try {
      const isJson = /\.json$/i.test(file.name) || /^[[{]/.test(text.trim())
      if (isJson) {
        const data = JSON.parse(text)
        incoming = (Array.isArray(data) ? data : [data]).filter((x) => x && typeof x === 'object')
        const kk = new Set<string>()
        for (const row of incoming) for (const k of Object.keys(row)) if (!keySet.has(k)) kk.add(k)
        ignored = [...kk]
      } else {
        const cells = parseCsv(text)
        if (cells.length < 2) throw new Error('表头之外没有数据行')
        const head = cells[0].map((h) => byLabel(h.trim()))
        ignored = cells[0].filter((h, i) => h.trim() !== '' && !head[i]).map((h) => h.trim())
        if (!head.some((k) => k === titleKey)) throw new Error(`没找到「${fields.find((f) => f.key === titleKey)?.label ?? titleKey}」这一列`)
        incoming = cells.slice(1).map((line) => {
          const rec: Record<string, unknown> = {}
          head.forEach((k, i) => {
            if (k && line[i] != null) rec[k] = line[i]
          })
          return rec
        })
      }
    } catch (err) {
      toast(`导入失败：${err instanceof Error ? err.message : '文件读不动'}`, 'error')
      return
    }

    /* 归一 + 查重：同一份文件导两次不该翻倍，文件内部同名也只留第一条 */
    const existing = new Map<string, number>()
    for (const r of rows) {
      const n = String((r as unknown as Record<string, unknown>)[titleKey] ?? '').trim()
      if (n && r.id != null) existing.set(n.toLowerCase(), r.id)
    }
    const planRows: ImportRow[] = []
    const seen = new Set<string>()
    let skipped = 0
    for (const rawRow of incoming) {
      const row = config.makeDefault(rows) as unknown as Record<string, unknown>
      for (const f of fields) {
        if (!(f.key in rawRow)) continue
        const v = coerceField(f, rawRow[f.key])
        if (v !== undefined) row[f.key] = v
      }
      const name = String(row[titleKey] ?? '').trim()
      if (!name) {
        skipped++
        continue
      }
      const key = name.toLowerCase()
      if (seen.has(key)) {
        skipped++
        continue
      }
      seen.add(key)
      planRows.push({ key, data: row, dupId: existing.get(key) ?? null })
    }
    if (!planRows.length) {
      toast(`没有可导入的行${skipped ? `（${skipped} 条没名字或重复）` : ''}`, 'error')
      return
    }
    setImp({ rows: planRows, skipped, fileName: file.name, overwrite: false, ignored })
  }

  /** 预览确认后真正写库：一个事务，要么全进要么全不进 */
  const commitImport = async () => {
    if (!imp || readOnly) return
    const todo = imp.rows.filter((r) => r.dupId == null || imp.overwrite)
    if (!todo.length) {
      toast('没有要写入的行：重名的都按「跳过」处理了', 'info')
      setImp(null)
      return
    }
    const added: number[] = []
    const updated: number[] = []
    try {
      await db.transaction('rw', table, db.settingHistory, async () => {
        for (const r of todo) {
          if (r.dupId != null) {
            const id = r.dupId
            const prev = (await table.get(id)) as unknown as Record<string, unknown> | undefined
            const after = { ...(prev ?? {}), ...r.data, updatedAt: Date.now() }
            await table.update(id, { ...r.data, updatedAt: Date.now() } as never)
            updated.push(id)
            if (prev) await recordHistory(table.name, prev, after, '导入覆盖')
          } else {
            const id = (await table.add(r.data as T)) as number
            added.push(id)
            await recordHistory(table.name, {}, { ...r.data, id }, '导入')
          }
        }
      })
    } catch (err) {
      noteError(err, `setting-import:${table.name}`)
      toast(`导入失败，一条都没写进去：${err instanceof Error ? err.message : '原因不明'}`, 'error')
      setImp(null)
      return
    }
    setQuery('')
    setQuick('all')
    setImp(null)
    const dupSkipped = imp.rows.length - todo.length
    toast(
      `导入 ${added.length} 条${updated.length ? `、覆盖 ${updated.length} 条（覆盖的要去各条「改动历史」里退回）` : ''}${dupSkipped ? `、跳过重复 ${dupSkipped} 条` : ''}${imp.skipped ? `、跳过没名字 ${imp.skipped} 条` : ''}`,
      'ok',
      added.length
        ? {
            label: '撤销新增',
            run: () => {
              void (async () => {
                for (const id of added) {
                  const row = (await table.get(id)) as unknown as T | undefined
                  if (!row) continue
                  await trashSetting(table.name as SettingTableName, row)
                }
                toast(`已撤销新增的 ${added.length} 条；覆盖过的条目请在各自「改动历史」里退回`, 'ok')
              })()
            },
          }
        : undefined,
    )
  }

  /* 预览里要显示的数字 */
  const impNew = imp ? imp.rows.filter((r) => r.dupId == null).length : 0
  const impDup = imp ? imp.rows.length - impNew : 0
  const impTodo = impNew + (imp?.overwrite ? impDup : 0)

  const quickChips: { key: string; label: string; n: number }[] = [
    // 夹在最前面：刚改完的人正在找它，别让它排在五个筛选后面
    ...(sessionEdits.size ? [{ key: 'session', label: '本次改过', n: sessionEdits.size }] : []),
    ...(hasVolume ? [{ key: 'no-volume', label: '未标卷', n: rows.filter((r) => (r as never as Record<string, unknown>).revealVolume == null).length }] : []),
    ...(unused ? [{ key: 'unused', label: '未引用', n: unused.size }] : []),
    { key: 'unnamed', label: '未命名', n: rows.filter((r) => !String((r as never as Record<string, unknown>)[titleKey] ?? '').trim()).length },

    // 改完二十条想回看，只能靠记忆找 —— 这个筛就是那把记忆。
    // 一条都没改过就不摆：0 值的筛是噪音，还会把「未引用」挤到第二行
    ...(rows.some((r) => Date.now() - Number((r as never as Record<string, unknown>).updatedAt ?? 0) < 86400000)
      ? [
          {
            key: 'recent',
            label: '近一天改过',
            n: rows.filter((r) => Date.now() - Number((r as never as Record<string, unknown>).updatedAt ?? 0) < 86400000).length,
          },
        ]
      : []),
    ...(config.quickExtras ?? []).map((x) => ({
      key: x.key,
      label: x.label,
      n: rows.filter((r) => x.test(r as never as Record<string, unknown>)).length,
    })),
    // 备查 / 废弃：数出来才看得见「我留了多少不算数的东西」；0 条不占位置
    ...(fields.some((f) => f.key === 'lifecycle')
      ? [
          {
            key: 'archive',
            label: '备查',
            n: rows.filter((r) => (r as never as Record<string, unknown>).lifecycle === '备查').length,
          },
          {
            key: 'retired',
            label: '废弃',
            n: rows.filter((r) => (r as never as Record<string, unknown>).lifecycle === '废弃').length,
          },
        ]
      : []),
  ]
    .filter((c) => c.n > 0 || c.key === quick)
    // 同一件事只留一个名字：名词表的 quickExtras 已有「未标卷」，通用快筛也有一条，会并排出现两个同字 chip
    .filter((c, i, arr) => arr.findIndex((x) => x.label === c.label) === i)

  /**
   * L-02：列表卡片的高度上限。
   *
   * 原来写的是 max-h-[calc(100vh-9rem)]：只减了顶栏 56px + 内边距，没减卡片上方那截
   * （页面页头 + 诊断条 + 分区导航）。实测 1280/1440/1920 三档，卡片底边都落在视口下 358px，
   * 列表自己的滚动条下半截也一起看不见。
   *
   * 现在按卡片的真实顶边算：没粘顶时按当前 y，粘顶后按 top-2 的 8px，于是「正好铺满一屏」。
   * 监听 window resize + main 滚动 + 文档尺寸变化（诊断条展开、页头换行都会改顶边）。
   */
  const cardRef = useRef<HTMLDivElement>(null)
  const [listMaxH, setListMaxH] = useState<number | null>(null)
  useEffect(() => {
    const el = cardRef.current
    if (!el) return
    let raf = 0
    let last = 0
    const measure = () => {
      // 堆叠布局（<1180）里列表不是并排的那一栏，别按视口高度把它压扁
      if (window.innerWidth < 1180) {
        if (last !== -1) {
          last = -1
          setListMaxH(null)
        }
        return
      }
      const top = el.getBoundingClientRect().top
      // 粘顶（top-2 = 8px）之后按 8 算，否则按卡片当前在视口里的位置算
      const base = top <= 12 ? 8 : top
      const next = Math.max(320, Math.round(window.innerHeight - base - 16))
      if (Math.abs(next - last) < 4) return
      last = next
      setListMaxH(next)
    }
    const schedule = () => {
      if (raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        measure()
      })
    }
    schedule()
    window.addEventListener('resize', schedule)
    const main = document.getElementById('main')
    main?.addEventListener('scroll', schedule, { passive: true })
    const ro = new ResizeObserver(schedule)
    ro.observe(el)
    ro.observe(document.documentElement)
    return () => {
      if (raf) cancelAnimationFrame(raf)
      window.removeEventListener('resize', schedule)
      main?.removeEventListener('scroll', schedule)
      ro.disconnect()
    }
  }, [])

  // 960–1179 不再并排：左栏导航 + 列表已经把宽度吃光，详情只剩 320px，
  // 表单挤成竖条、工具条文字互相压。窄窗口改「列表在上、详情在下」，各自吃满整宽。
  return (
    <div className="grid gap-3 min-[1180px]:grid-cols-[minmax(260px,320px)_minmax(0,1fr)]">
      {/* 中栏：列表
          P2-E8：61 条名词时这张卡片会长到 3400px，把「＋加一个」顶到第二屏去。
          所以任何窗口都给它一个视口内的高度上限，列表自己在里面滚 ——
          高度上限以前挂在 lg:(1024) 上，960 最小窗口里列表按内容撑到 2500px，
          详情被顶到 4000px 之外（审查 P0-1）。粘顶与并排仍然只在 lg 生效。 */}
      <div
        ref={cardRef}
        style={listMaxH ? { maxHeight: listMaxH } : undefined}
        className="flex min-h-0 min-w-0 max-h-[calc(100vh-9rem)] flex-col rounded-xl border border-line bg-surface min-[1180px]:sticky min-[1180px]:top-2 min-[1180px]:self-start"
      >
        <div className="space-y-2 border-b border-line px-2.5 py-2">
          {/* 搜索框至少 9rem、按钮不换行：以前四件挤在 318px 里，输入框被压到 134px，
              按钮文字在 h-8 的盒子里换行溢出，压到下一行的下拉上 */}
          <div className="flex flex-wrap items-center gap-1.5">
            <Input
              data-testid="nf-set-search"
              placeholder="搜名字、别名或定义"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="h-8 w-full min-w-0 flex-1"
              aria-label="搜索这一栏"
              aria-describedby="nf-set-q-hint"
              title={QUERY_HINT}
            />
            {!readOnly && (
              <>
                <input
                  ref={importRef}
                  type="file"
                  accept=".csv,.json,text/csv,application/json"
                  aria-label={`导入${config.addLabel}`}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    e.target.value = ''
                    if (f) void importFile(f)
                  }}
                />
              </>
            )}
            <button
              type="button"
              data-testid="nf-set-sort"
              onClick={cycleSort}
              title={`排序：${SORT_LABEL[sort]}（点一下换一种；只换看法，不改库里的次序）`}
              className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-md border border-line px-2 text-small text-ink-soft hover:border-ink-soft/60 hover:text-ink"
            >
              {SORT_LABEL[sort]}
            </button>
            <button
              type="button"
              onClick={cycleDensity}
              title={`密度：${DENSITY_LABEL[density]}（D 切换）`}
              className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-md border border-line px-2 text-small text-ink-soft hover:border-ink-soft/60 hover:text-ink"
            >
              {DENSITY_LABEL[density]}
            </button>
          </div>

          {query.trim() && clauses.length > 1 && (
            <p id="nf-set-q-hint" className="px-0.5 text-micro leading-relaxed text-ink-soft/85">
              {clauses.map((c) => (c.neg ? '不含「' : '含「') + c.value + '」').join(' · ')}
              {hl ? `，高亮「${hl}」` : ''}
            </p>
          )}
          {/* L-03：筛选以前是带边框的一块，320px 宽的栏里换行成 3–4 行，工具栏固定吃掉 275px
              （1280×840 实测：列表卡 696 高，内部只剩 421 看内容）。
              现在拆成两行：类型 / 卷一行，快筛 chip 一行横向滚动不换行。
              导入与各栏自己的按钮退到 chip 行末尾 —— 低频，也不该把快筛挤到看不见。 */}
          <div className="flex items-center gap-1.5">
            {config.typeFilter && (
              <Select
                value={typeVal}
                onChange={(e) => setTypeVal(e.target.value)}
                className="h-7 min-w-0 flex-1 text-small"
                aria-label={`按${config.typeFilter.label}筛选`}
              >
                <option value="">全部{config.typeFilter.label}</option>
                {config.typeFilter.options.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </Select>
            )}
            {hasVolume && (
              <Select
                value={volView}
                onChange={(e) => setVolView(e.target.value)}
                className="h-7 min-w-0 flex-1 text-small"
                aria-label="按释放卷看"
                data-testid="nf-set-volume-view"
              >
                <option value="">全部卷（{volTally.total}）</option>
                <option value="none">未标卷（{volTally.unmarked}）</option>
                {Array.from({ length: VOLUME_MAX }, (_, i) => i + 1).map((v) => (
                  <option key={v} value={String(v)}>
                    第 {v} 卷（{volTally.byVolume.get(v) ?? 0}）
                  </option>
                ))}
              </Select>
            )}
            <span className="ml-auto shrink-0 pl-1 text-small tabular-nums text-ink-soft">
              {visible.length}/{rows.length}
            </span>
          </div>
          <div className="thin-scroll flex items-center gap-1.5 overflow-x-auto">
            <button
              type="button"
              aria-pressed={quick === 'all'}
              onClick={() => setQuick('all')}
              className={`inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-md border px-2 text-small ${
                quick === 'all' ? 'border-brand/40 bg-brand/8 text-brand' : 'border-line text-ink-soft hover:text-ink'
              }`}
            >
              全部 {rows.length}
            </button>
            {quickChips.map((c) => (
              <button
                key={c.key}
                type="button"
                data-testid="nf-set-chip"
                data-quick={c.key}
                aria-pressed={quick === c.key}
                onClick={() => setQuick((v) => (v === c.key ? 'all' : c.key))}
                className={`inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2 text-small ${
                  quick === c.key
                    ? 'border-warn-line-strong bg-warn-bg text-warn-ink'
                    : 'border-line text-ink-soft hover:border-ink-soft/60 hover:text-ink'
                }`}
              >
                {c.label}
                <span className="tabular-nums opacity-80">{c.n}</span>
              </button>
            ))}
            {!readOnly && (
              <>
                {config.toolbarExtra}
                <button
                  type="button"
                  onClick={() => importRef.current?.click()}
                  title="导入 CSV / JSON：CSV 表头写字段名，JSON 写字段 key"
                  className="inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-md border border-line px-2 text-small text-ink-soft hover:border-ink-soft/60 hover:text-ink"
                >
                  导入
                </button>
              </>
            )}
          </div>        </div>

        {sessionEdits.size > 0 && (
          <div
            data-testid="nf-set-session-bar"
            className="flex flex-wrap items-center gap-1.5 border-b border-brand/20 bg-brand/5 px-2.5 py-1 text-small text-ink-soft"
          >
            <span className="tabular-nums">本次改了 {sessionEdits.size} 条</span>
            <button
              type="button"
              onClick={() => setQuick((v) => (v === 'session' ? 'all' : 'session'))}
              className="rounded-md border border-brand/40 px-1.5 text-brand hover:bg-brand/10"
            >
              {quick === 'session' ? '看全部' : '只看这些'}
            </button>
            <button
              type="button"
              onClick={() => {
                setSessionEdits(new Set())
                // 「清空」要真的回到全部：类型 / 卷次筛选现在按栏记住，不清掉的话
                // 点完「清空」列表还是只剩第 1 卷那两条，人会以为按钮没生效。
                setQuick('all')
                setVolView('')
                setTypeVal('')
              }}
              className="ml-auto underline decoration-line underline-offset-2 hover:text-ink"
            >
              清空
            </button>
          </div>
        )}
        {hasVolume && volView && (
          <div
            data-testid="nf-set-volume-strip"
            className="flex flex-wrap items-center gap-2 border-b border-line bg-paper/50 px-2.5 py-1 text-small text-ink-soft"
          >
            <span className="tabular-nums">
              {volumeLabel(volView === 'none' ? null : Number(volView))} · {visible.length} 条
            </span>
            <button
              type="button"
              data-testid="nf-set-volume-export"
              onClick={() => exportRows(visible, `${volumeLabel(volView === 'none' ? null : Number(volView))}清单`)}
              className="rounded-md border border-line px-1.5 hover:border-brand/40 hover:text-brand"
            >
              导出清单
            </button>
            {/* 按卷导 MD（P1-8）：CSV 给表格，MD 这一卷直接发给人 / 喂给 AI */}
            <button
              type="button"
              data-testid="nf-set-volume-md"
              onClick={() => exportMarkdown(visible, `${volumeLabel(volView === 'none' ? null : Number(volView))}设定`)}
              title="把这一卷的设定导成 Markdown：字段标题在前，空字段不占行"
              className="rounded-md border border-line px-1.5 hover:border-brand/40 hover:text-brand"
            >
              导 MD
            </button>
          </div>
        )}
        <div
          ref={listRef}
          role="listbox"
          data-testid="nf-set-list"
          aria-label={config.addLabel}
          aria-activedescendant={
            selected != null && visible.some((r) => r.id === selected) ? `set-opt-${selected}` : undefined
          }
          tabIndex={0}
          onKeyDown={onListKey}
          onScroll={(e) => {
            if (!windowed || shown >= visible.length) return
            const box = e.currentTarget
            if (box.scrollHeight - box.scrollTop - box.clientHeight > WINDOW_AHEAD_PX) return
            setCap((c) => Math.min(visible.length, c + WINDOW_STEP))
          }}
          className="thin-scroll min-h-[240px] flex-1 overflow-y-auto p-1 outline-none focus-visible:ring-2 focus-visible:ring-brand/30"
        >
          {visible.length === 0 ? (
            // 列表卡片本身已经有边框，里面再套两个虚线大框就变成「三层面板」，
            // 空态只留一行话 + 一个文字入口，视觉上层级才对。
            <div className="flex min-h-[180px] flex-col items-center justify-center gap-1.5 px-3 py-6 text-center">
              <p className="max-w-[30rem] text-small leading-relaxed text-ink-soft">
                {query.trim()
                  ? `没搜到「${query.trim()}」—— 换个词，或清空搜索看全部。`
                  : quick !== 'all'
                    ? '这个筛选下没有条目 —— 切回「全部」看看。'
                    : (config.empty ?? '还没有内容。先加一条，别急着填满。')}
              </p>
              {!readOnly && rows.length === 0 && (
                <button
                  type="button"
                  data-testid="nf-set-template"
                  onClick={downloadTemplate}
                  className="rounded-md px-2 py-1 text-small text-brand/90 transition-colors hover:bg-brand/10 hover:text-brand"
                >
                  从 Excel 批量导入？先下载模板（表头 + 一行示例）
                </button>
              )}
            </div>
          ) : (
            renderRows.map((r) => {
              const rec = r as unknown as Record<string, unknown>
              const on = r.id === selected
              const checked = r.id != null && picked.has(r.id)
              const name = String(rec[titleKey] ?? '')
              const summary = config.summary?.(r) ?? ''
              return (
                <div
                  key={r.id}
                  id={`set-opt-${r.id}`}
                  role="option"
                  aria-selected={on}
                  data-testid="nf-set-row"
                  data-row-id={r.id}
                  onClick={(e) => clickRow(r.id!, e.shiftKey)}
                  className={`group flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 transition-colors ${DENSITY_H[density]} ${
                    on ? 'bg-brand/8 ring-1 ring-inset ring-brand/25' : 'hover:bg-paper-deep/70'
                  }`}
                >
                  {selectedCount > 0 && (
                    <Checkbox
                      size="sm"
                      checked={checked}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() =>
                        setPicked((prev) => {
                          const next = new Set(prev)
                          if (r.id != null) {
                            if (next.has(r.id)) next.delete(r.id)
                            else next.add(r.id)
                          }
                          return next
                        })
                      }
                      aria-label={`选择 ${name || '未命名'}`}
                      className="mt-1"
                    />
                  )}
                  {/* L-04：引/首/卷 原来挂在行的最外层，于是它们把**两行**一起挤窄——
                      摘要只剩 116px（≈7 个汉字），等于没有摘要。现在三个徽标收到第一行右侧，
                      摘要独占整行宽度（320 栏里约 288px），行高不变。 */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className={`truncate text-small ${name ? 'text-ink' : 'text-ink-soft/85'}`}>
                        <Highlight text={name || '未命名'} q={hl} />
                      </span>
                      {config.badge?.(r)}
                      {lifecycleOf(rec) !== '在用' && <Badge tone="muted">{lifecycleOf(rec)}</Badge>}
                      <span className="ml-auto flex shrink-0 items-center gap-1">
                        {refs && r.id != null && (
                          <span
                            title={
                              refs.get(r.id)
                                ? `正文里 ${refs.get(r.id)!.chapters} 章用到，共 ${refs.get(r.id)!.total} 次`
                                : '正文里一次都没出现'
                            }
                            className={`rounded px-1 text-micro tabular-nums ${
                              refs.get(r.id) ? 'text-ink-soft/85' : 'text-warn-ink-soft/85'
                            }`}
                          >
                            {refs.get(r.id) ? `引${refs.get(r.id)!.total}` : '0引'}
                          </span>
                        )}
                        {refs && r.id != null && refs.get(r.id)?.firstIndex != null && (
                          <span
                            title={`首现第 ${refs.get(r.id)!.firstIndex} 章`}
                            className="rounded px-1 text-micro tabular-nums text-ink-soft/85"
                          >
                            首{refs.get(r.id)!.firstIndex}
                          </span>
                        )}
                        {hasVolume && (
                          <span
                            title={rec.revealVolume == null ? '还没标释放卷' : `第 ${rec.revealVolume} 卷释放`}
                            className={`rounded px-1 text-micro tabular-nums ${
                              rec.revealVolume == null ? 'text-warn-ink-soft/85' : 'text-ink-soft'
                            }`}
                          >
                            {rec.revealVolume == null ? '—' : `卷${rec.revealVolume}`}
                          </span>
                        )}
                      </span>
                    </div>
                    {summary && (
                      <div className={`mt-0.5 truncate ${density === 'comfy' ? 'text-small' : 'text-micro'} text-ink-soft/85`}>
                        <Highlight text={summary} q={hl} />
                      </div>
                    )}
                  </div>
                </div>
              )
            })
          )}
          {windowed && shown < visible.length && (
            <div role="presentation" className="flex items-center justify-between gap-2 px-2 py-1.5">
              <span className="text-small tabular-nums text-ink-soft/85">
                已显示 {shown} / {visible.length}
              </span>
              <button
                type="button"
                data-testid="nf-set-more"
                onClick={() => setCap(visible.length)}
                className="rounded-md border border-line px-2 py-0.5 text-small text-ink-soft hover:border-brand/40 hover:text-brand"
              >
                显示全部
              </button>
            </div>
          )}
        </div>

        {/* 新增常驻：以前只在「列表里超过 4 条」时才出现，空栏（世界观 0 条、刚建的新栏）
            连一个能点的「加一条」都没有（e2e b4 直接卡在这里）。这条同时是 b5 验的 sticky 入口。 */}
        {!readOnly && (
          <div className="border-t border-line p-2">
            <Btn size="sm" onClick={() => void add()} className="w-full justify-center border-dashed">
              + {config.addLabel}
            </Btn>
          </div>
        )}
        {selectedCount > 0 && (
          <div
            data-testid="nf-set-batch"
            className="flex flex-wrap items-center gap-1.5 border-t border-line bg-paper/60 px-2 py-1.5 text-small text-ink-soft"
          >
            <span className="tabular-nums" role="status" aria-live="polite">
              已选 {selectedCount} 条
            </span>
            {hasVolume && (
              <span className="flex items-center gap-1">
                标卷
                <Select
                  aria-label="批量标释放卷"
              data-testid="nf-set-batch-volume"
                  defaultValue=""
                  onChange={(e) => void batchSetVolume(e.target.value === '' ? null : Number(e.target.value))}
                  className="h-7 w-20 text-small"
                >
                  <option value="">—</option>
                  {Array.from({ length: VOLUME_MAX }, (_, i) => i + 1).map((v) => (
                    <option key={v} value={v}>
                      第 {v} 卷
                    </option>
                  ))}
                </Select>
              </span>
            )}
            {hasVolume && (
              <span className="flex items-center gap-1">
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={splitPer}
                  onChange={(e) => setSplitPer(Number(e.target.value))}
                  aria-label="按序分卷：每卷几条"
                  data-testid="nf-set-split-per"
                  className="h-7 w-14 rounded-md border border-line bg-surface px-1.5 text-small tabular-nums"
                />
                <button
                  type="button"
                  data-testid="nf-set-split-run"
                  onClick={() => void batchSplitVolumes()}
                  title="按列表顺序，每 N 条标一卷，从第 1 卷开始"
                  className="inline-flex h-7 items-center rounded-md px-2 text-ink-soft hover:bg-brand/8 hover:text-brand"
                >
                  按序分卷
                </button>
              </span>
            )}
            {config.typeFilter && (
              <Select
                aria-label="批量改类型"
                defaultValue=""
                onChange={(e) => e.target.value && void batchSetType(e.target.value)}
                className="h-7 max-w-28 text-small"
              >
                <option value="">改类型</option>
                {config.typeFilter.options.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </Select>
            )}
            {/* D-10：选一格就立刻清空，误选一次就是 12 条正文没了（虽然有历史可撤，
                但作者不知道要撤）。改成先选字段、再点「确认清空」，条数写在问句里。 */}
            {!readOnly && !clearPending && (
              <Select
                aria-label="批量清空某一格"
                data-testid="nf-set-batch-clear"
                defaultValue=""
                onChange={(e) => {
                  const k = e.target.value
                  e.currentTarget.value = ''
                  if (k) setClearPending(k)
                }}
                className="h-7 max-w-32 text-small"
              >
                <option value="">清空某格…</option>
                {fields
                  .filter((f) => f.key !== titleKey)
                  .map((f) => (
                    <option key={f.key} value={f.key}>
                      {f.label}
                    </option>
                  ))}
              </Select>
            )}
            {!readOnly && clearPending && (
              <span
                data-testid="nf-set-batch-clear-confirm"
                className="inline-flex h-7 items-center gap-1.5 rounded-md border border-warn-line bg-warn-bg px-2 text-small text-warn-ink"
              >
                清空 {selectedCount} 条的「{fields.find((f) => f.key === clearPending)?.label ?? clearPending}」？
                <button
                  type="button"
                  onClick={() => {
                    const k = clearPending
                    setClearPending('')
                    void batchClearField(k)
                  }}
                  className="rounded px-1 font-medium underline decoration-warn-ink/40 underline-offset-2 hover:bg-warn-bg-strong"
                >
                  清空
                </button>
                <button
                  type="button"
                  onClick={() => setClearPending('')}
                  className="rounded px-1 text-ink-soft hover:text-ink"
                >
                  取消
                </button>
              </span>
            )}
            {!readOnly && selectedCount === 2 && (
              <button
                type="button"
                onClick={() => void mergePicked()}
                title="把第二条并进第一条：名字进别名、正文进备注，第二条进回收站"
                className="inline-flex h-7 items-center rounded-md px-2 text-ink-soft hover:bg-brand/8 hover:text-brand"
              >
                合并这两条
              </button>
            )}
            {!readOnly && (
              <button
                type="button"
                onClick={() => void batchDelete()}
                className="inline-flex h-7 items-center rounded-md px-2 text-ink-soft hover:bg-danger-bg hover:text-danger-ink"
              >
                删除
              </button>
            )}
            <button
              type="button"
              onClick={() => batchExport()}
              className="inline-flex h-7 items-center rounded-md px-2 text-ink-soft hover:bg-paper-deep hover:text-ink"
            >
              导出选中
            </button>
            <button
              type="button"
              data-testid="nf-set-batch-md"
              onClick={() => exportMarkdown(pickedRows(), `选中 ${selectedCount} 条`)}
              title="导出成 Markdown：字段标题在前，空字段不占行，适合发给编辑或喂给 AI 查一致性"
              className="inline-flex h-7 items-center rounded-md px-2 text-ink-soft hover:bg-paper-deep hover:text-ink"
            >
              导 MD
            </button>
            <button
              type="button"
              onClick={() => setPicked(new Set())}
              className="ml-auto underline decoration-line underline-offset-2 hover:text-ink"
            >
              清空
            </button>
          </div>
        )}
      </div>

      {/* 右栏：详情 */}
      <div
        ref={detailRef}
        className="min-w-0 space-y-3"
        onFocusCapture={(e) => {
          // 记「最后碰过哪一格」：keep / set / clear 的三段判定与人物卡共用一份（src/lib/fieldTarget.ts）
          const t = trackField(e.target, (k) => {
            const def = fields.find((f) => f.key === k)
            if (!def) return 'unknown'
            return def.type === 'text' || def.type === 'textarea' ? 'text' : 'other'
          })
          if (t.act === 'keep') return
          if (t.act === 'clear') {
            lastField.current = null
            setLastFieldKey('')
            return
          }
          lastField.current = { key: t.key, el: t.el }
          setLastFieldKey(t.key)
        }}
      >
        {config.detailTop}
        {selectedRow ? (
          <DetailPane
            key={selectedRow.id}
            row={selectedRow}
            table={table}
            fields={fields}
            titleKey={titleKey}
            readOnly={readOnly}
            focusSignal={focusSignal}
            detailNote={config.detailNote}
            onDeleted={() => void remove(selectedRow)}
            onDuplicate={() => void duplicate(selectedRow)}
            onPickSibling={pickSibling}
            refs={selectedRow.id != null ? refs?.get(selectedRow.id) : undefined}
            onOpenChapter={onOpenChapter}
            guard={
              config.validateField
                ? (key, value) => config.validateField!(key, value, selectedRow)
                : undefined
            }
            query={hl}
            onEdited={(id) => setSessionEdits((prev) => new Set(prev).add(id))}
            aside={config.detailAside?.(selectedRow)}
          />
        ) : (
          <EmptyHint>在列表里点一条，这里才会展开字段 —— 列表负责找，详情负责改。</EmptyHint>
        )}

        {/* L-06：素材条原本压在详情上方，把右栏整体顶低 95px（列表卡 top=502、详情卡 top=597），
            左右两栏永远对不齐。挪到详情底部 —— 和人物卡、大纲卷卡是同一个位置。 */}
        {selectedRow && (
          <SettingMaterial
            projectId={projectId}
            readOnly={readOnly}
            targetLabel={lastFieldLabel}
            onInsert={(block) => insertMaterial(block)}
          />
        )}

        {/* 导入预览（P0-5）：先看清新增/重名/跳过各多少，再决定写不写 */}
        {imp && (
          <Dialog
            label="导入预览"
            dismissOnScrim={false}
            panelClassName="w-full max-w-lg rounded-2xl border border-line bg-surface p-4 shadow-xl"
            onClose={() => setImp(null)}
          >
            <h2 className="text-sm font-semibold text-ink">导入预览 · {imp.fileName}</h2>
            <p className="mt-1.5 text-small leading-relaxed text-ink-soft">
              新增 <strong className="text-ink">{impNew}</strong> 条
              {impDup > 0 && (
                <>
                  ，重名 <strong className="text-ink">{impDup}</strong> 条
                </>
              )}
              {imp.skipped > 0 && (
                <>
                  ，没名字或文件内重复跳过 <strong className="text-ink">{imp.skipped}</strong> 行
                </>
              )}
              。写进去的每一条都会留一版历史。
            </p>
            {imp.ignored.length > 0 && (
              <p
                data-testid="nf-set-import-ignored"
                className="mt-1.5 rounded-lg border border-amber-300/60 bg-amber-50/60 px-2.5 py-1.5 text-small leading-relaxed text-ink-soft"
              >
                有 {imp.ignored.length} 列没认出来，已忽略：
                <strong className="text-ink">{imp.ignored.slice(0, 6).join('、')}</strong>
                {imp.ignored.length > 6 ? ' 等' : ''}。列名要跟这一栏的字段标题一致（
                {fields.map((x) => x.label).slice(0, 3).join(' / ')}…），或者直接用「下载模板」。
              </p>
            )}
            {impDup > 0 && (
              <div className="mt-2 space-y-1 rounded-lg border border-line px-2.5 py-2 text-small">
                <div className="text-ink-soft/85">重名的怎么处理：</div>
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="nf-import-dup"
                    checked={!imp.overwrite}
                    onChange={() => setImp({ ...imp, overwrite: false })}
                  />
                  跳过（保留库里原有的 {impDup} 条）
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="nf-import-dup"
                    checked={imp.overwrite}
                    onChange={() => setImp({ ...imp, overwrite: true })}
                  />
                  覆盖（用文件里的值更新这 {impDup} 条）
                </label>
              </div>
            )}
            <div
              data-testid="nf-set-import-preview"
              className="mt-2 max-h-40 overflow-y-auto rounded-lg border border-line px-2.5 py-1.5 text-small"
            >
              {imp.rows.slice(0, 6).map((r) => (
                <div key={r.key} className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-ink">{String(r.data[titleKey] ?? '')}</span>
                  {r.dupId != null && <span className="shrink-0 text-warn-soft">重名</span>}
                </div>
              ))}
              {imp.rows.length > 6 && <div className="text-ink-soft/85">……还有 {imp.rows.length - 6} 行</div>}
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <span className="flex flex-wrap items-center gap-2 text-small text-ink-soft/85">
                新增的写完可以一键撤销（进回收站，7 天内能捞）；覆盖的不在撤销里，去那条的「改动历史」退回。
                <button
                  type="button"
                  data-testid="nf-set-template-dialog"
                  onClick={downloadTemplate}
                  className="underline decoration-line underline-offset-2 hover:text-brand"
                >
                  下载模板
                </button>
              </span>
              <span className="flex items-center gap-2">
                <Btn size="sm" variant="ghost" onClick={() => setImp(null)}>
                  取消
                </Btn>
                <Btn size="sm" onClick={() => void commitImport()} disabled={impTodo === 0}>
                  写入 {impTodo} 条
                </Btn>
              </span>
            </div>
          </Dialog>
        )}
      </div>
    </div>
  )
}
