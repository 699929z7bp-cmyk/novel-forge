import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Table } from 'dexie'
import type { ID, SettingTableName } from '../db/types'
import { toast } from '../lib/toast'
import { noteError } from '../lib/errorLog'
import { clearSaveState, markSaveError, markSaved, markSaving, saveLabel, useSaveStatus } from '../lib/saveStatus'
import { clampVolume, isVolumeKey } from '../lib/volume'
import { restoreSetting, trashSetting } from '../lib/trash'
import { Btn, Checkbox, EmptyHint, Input, Select, Textarea } from './ui'
import { TagInput } from './TagInput'
import { ConfirmButton } from './ConfirmButton'
import { historyOf, recordHistory, rollbackTo, type HistoryEntry } from '../lib/settingHistory'
import { discardDraft, onDiscardDraft } from '../lib/settingDraftBus'
import type { RefSummary } from '../lib/settingIndex'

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

export interface FieldDef {
  key: string
  label: string
  type: 'text' | 'textarea' | 'tags' | 'select' | 'number' | 'chapter' | 'checkbox'
  options?: readonly string[]
  placeholder?: string
  /** 占满整行 */
  wide?: boolean
  min?: number
  max?: number
  step?: number
  /** 字段下的一句说明：这一栏的口径、会触发什么校验 */
  hint?: string
  /** tags 字段的候选值：点着选，不是自由填（盟友 / 敌对这类外键） */
  suggest?: readonly string[]
  /** 候选值的来源说明，拼在「从…选」里 */
  suggestFrom?: string
}

export type Density = 'comfy' | 'compact' | 'tight'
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
  /** 详情底部的这一栏专属提示（旧类型、迁移说明） */
  detailNote?: (r: T) => ReactNode
  requiredKeys?: string[]
}

const DENSITY_ORDER: Density[] = ['comfy', 'compact', 'tight']
const DENSITY_LABEL: Record<Density, string> = { comfy: '宽松', compact: '紧凑', tight: '密集' }
const DENSITY_H: Record<Density, string> = { comfy: 'min-h-14', compact: 'min-h-11', tight: 'min-h-8' }
const DENSITY_KEY = 'nf:setting-density'

const toneClass = (tone: 'muted' | 'ok' | 'warn' | 'busy'): string =>
  tone === 'warn'
    ? 'text-danger-ink'
    : tone === 'ok'
      ? 'text-brand/80'
      : tone === 'busy'
        ? 'text-ink-soft'
        : 'text-ink-soft/80'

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
      return (
        <Select
          aria-labelledby={labelId}
          data-setting-field={f.key}
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)}
          {...ro}
        >
          <option value="">未选</option>
          {/* 旧数据里的值不在选项表里，也得能显示出来，否则一打开就变「未选」 */}
          {(value != null && value !== '' && !f.options?.includes(String(value))
            ? [String(value), ...(f.options ?? [])]
            : (f.options ?? [])
          ).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </Select>
      )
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

function DetailPane<T extends RowLike>({
  row,
  table,
  fields,
  titleKey,
  readOnly,
  focusSignal,
  detailNote,
  onDeleted,
  onPickSibling,
  refs,
  onOpenChapter,
  guard,
  aside,
}: {
  row: T
  table: Table<T, number>
  fields: FieldDef[]
  titleKey: string
  readOnly: boolean
  focusSignal: number
  detailNote?: (r: T) => ReactNode
  onDeleted: () => void
  onPickSibling: (dir: 1 | -1) => void
  /** 这一条被哪些章引用（B3-3）；没建索引时是 undefined */
  refs?: RefSummary
  /** 点章号回正文并高亮（B3-4） */
  onOpenChapter?: (chapterIndex: number, term: string) => void
  /** 字段拦一道：返回一句话就不写库 */
  guard?: (key: string, value: unknown) => string | null
  /** 派生块（只读）：成员反查、等级表联动 */
  aside?: ReactNode
}) {
  const [draft, setDraft] = useState<T>(row)
  const [hist, setHist] = useState<HistoryEntry[] | null>(null)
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
      if (prev) {
        const after = { ...prev, ...changes, updatedAt: Date.now() }
        void recordHistory(table.name, prev, after, '修改').then(() => {
          if (Object.keys(pending.current).length === 0) {
            void historyOf(table.name, id).then(setHist)
          }
        })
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
      setDraft(row)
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

  return (
    <div ref={boxRef} className="rounded-xl border border-line bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3.5 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-semibold text-ink">
            {title || <span className="font-normal text-ink-soft/85">未命名</span>}
          </span>
          {label.text && (
            <span aria-live="polite" className={`text-small tabular-nums ${toneClass(label.tone)}`}>
              {label.text}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => onPickSibling(-1)}
            title="上一条（↑）"
            aria-label="上一条"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-soft hover:bg-paper-deep hover:text-ink"
          >
            ↑
          </button>
          <button
            type="button"
            onClick={() => onPickSibling(1)}
            title="下一条（↓）"
            aria-label="下一条"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-soft hover:bg-paper-deep hover:text-ink"
          >
            ↓
          </button>
        </div>
      </div>

      <div className="space-y-3 p-3.5">
        {fields.map((f) => {
          const labelId = `${uid}-${f.key}`
          return (
            <div key={f.key}>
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
              {f.hint && <p className="mt-1 text-small leading-relaxed text-ink-soft/80">{f.hint}</p>}
            </div>
          )
        })}
        {detailNote?.(draft)}
        {aside}

        {/* 引用：这条设定到底在正文里用过没有（B3-3） */}
        {refs && (
          <div className="rounded-lg border border-line/70 bg-paper/40 px-2.5 py-2">
            <div className="mb-1 flex items-baseline justify-between gap-2">
              <span className="text-h3 font-semibold text-ink-soft">
                正文引用
                <span className="ml-1 tabular-nums text-ink-soft/80">
                  {refs.chapters ? `${refs.chapters} 章 · 共 ${refs.total} 次` : '还没出现过'}
                </span>
              </span>
              {refs.firstIndex != null && <span className="text-small tabular-nums text-ink-soft/80">首现第 {refs.firstIndex} 章</span>}
            </div>
            {refs.chapters ? (
              <div className="flex flex-wrap gap-1">
                {refs.hits.slice(0, 24).map((h) => (
                  <button
                    key={h.chapterId}
                    type="button"
                    onClick={() => onOpenChapter?.(h.chapterIndex, title)}
                    title={`第 ${h.chapterIndex} 章出现 ${h.count} 次，点开回正文`}
                    className="rounded border border-line px-1.5 py-0.5 text-small tabular-nums text-ink-soft hover:border-brand/40 hover:text-brand"
                  >
                    {h.chapterIndex}
                  </button>
                ))}
                {refs.hits.length > 24 && <span className="text-small text-ink-soft/70">…还有 {refs.hits.length - 24} 章</span>}
              </div>
            ) : (
              <p className="text-small leading-relaxed text-ink-soft/85">
                正文里一次都没出现。要么找一章把它写进去，要么删掉——留着只会让设定表越来越不像自己的书。
              </p>
            )}
          </div>
        )}

        {/* 历史：只留最近 20 版，够退回「改坏之前」那一下（B3-8） */}
        {hist && hist.length > 0 && (
          <details className="rounded-lg border border-line/70 bg-paper/40 px-2.5 py-2">
            <summary className="cursor-pointer text-small text-ink-soft">
              改动历史 <span className="tabular-nums text-ink-soft/80">{hist.length} 版</span>
            </summary>
            <ul className="mt-1.5 space-y-1">
              {hist.slice(0, 6).map((h) => (
                <li key={h.id} className="flex items-baseline gap-2 text-small leading-relaxed text-ink-soft">
                  <span className="tabular-nums text-ink-soft/70">
                    {new Date(h.at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}
                  </span>
                  <span className="min-w-0 flex-1 truncate" title={h.fields.join('、')}>
                    {h.action}
                    {h.fields.length ? ` · ${h.fields.slice(0, 3).join('、')}${h.fields.length > 3 ? '…' : ''}` : ''}
                    <span className="text-ink-soft/70"> · {h.actor}</span>
                  </span>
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
                        toast('已退回这一版', 'ok')
                      }}
                      className="shrink-0 text-brand hover:underline"
                    >
                      退回这版
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-line px-3.5 py-2">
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
            title="删除这一条？（可在回收站恢复 7 天）"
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
      const n = Number(s)
      if (!Number.isFinite(n)) return null
      return f.type === 'chapter' ? clampVolume(s) : n
    }
    case 'tags':
      return s ? s.split(/[|,、;；]/).map((x) => x.trim()).filter(Boolean) : []
    case 'checkbox':
      return /^(1|是|true|yes|对|要有)$/i.test(s)
    default:
      return s
  }
}

/* ---------------- 工作台 ---------------- */

export function SettingWorkbench<T extends RowLike>({
  config,
  readOnly,
  initialQuick,
  initialQuery,
  initialId,
  onStateChange,
  refs,
  unused,
  onOpenChapter,
}: {
  config: WorkbenchConfig<T>
  readOnly: boolean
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
  const [typeVal, setTypeVal] = useState('')
  const [quick, setQuick] = useState<string>(initialQuick ?? 'all')
  const [density, setDensity] = useState<Density>(() => {
    const v = localStorage.getItem(DENSITY_KEY)
    return v === 'compact' || v === 'tight' ? v : 'comfy'
  })
  const [selected, setSelected] = useState<number | null>(initialId ?? null)
  const [focusSignal, setFocusSignal] = useState(0)
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [anchor, setAnchor] = useState<number | null>(null)
  const lastTrash = useRef<ID | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const importRef = useRef<HTMLInputElement>(null)

  const hasVolume = fields.some((f) => f.key === 'revealVolume')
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
  const visible = useMemo(() => {
    return [...rows]
      .sort((a, b) => sortKey(a) - sortKey(b))
      .filter((r) => {
        const rec = r as unknown as Record<string, unknown>
        if (config.typeFilter && typeVal && String(rec[config.typeFilter.key] ?? '') !== typeVal) return false
        if (quick === 'no-volume' && rec.revealVolume != null) return false
        if (quick === 'unnamed' && String(rec[titleKey] ?? '').trim()) return false
        if (quick === 'missing') {
          if (!required.every((k) => String(rec[k] ?? '').trim())) return false
        }
        if (quick === 'unused') {
          if (r.id == null || !unused?.has(r.id)) return false
        }
        const extra = config.quickExtras?.find((x) => x.key === quick)
        if (extra && !extra.test(rec)) return false
        if (q && !textOf(r).includes(q)) return false
        return true
      })
  }, [rows, typeVal, quick, q, config.typeFilter, config.quickExtras, required, titleKey, fields, unused])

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

  const remove = async (row: T) => {
    if (readOnly || row.id == null) return
    const label = String((row as unknown as Record<string, unknown>)[titleKey] ?? '')
    const id = await trashSetting(table.name as SettingTableName, row)
    if (id == null) return
    // 删了也要留一版：回收站清空之后，历史是唯一还能看见原文的地方
    void recordHistory(table.name, row as unknown as Record<string, unknown>, {}, '删除')
    lastTrash.current = id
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
      const id = lastTrash.current
      if (id == null) return
      e.preventDefault()
      lastTrash.current = null
      void restoreSetting(id).then((tbl) => {
        if (tbl) toast('已撤销删除', 'ok')
      })
    }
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
  }

  const selectedRow = visible.find((r) => r.id === selected) ?? null
  const pickSibling = (dir: 1 | -1) => {
    const i = visible.findIndex((r) => r.id === selected)
    const next = visible[Math.min(visible.length - 1, Math.max(0, i + dir))]
    if (next) setSelected(next.id ?? null)
  }

  const selectedCount = picked.size

  /* 批量动作：只动选中的那几条，写完给一句话回执，不弹第二个确认框 */
  const pickedRows = () => rows.filter((r) => r.id != null && picked.has(r.id))

  const batchSetVolume = async (v: number | null) => {
    if (readOnly) return
    const targets = pickedRows()
    for (const r of targets) {
      await table.update(r.id!, { revealVolume: v, updatedAt: Date.now() } as never)
    }
    setPicked(new Set())
    toast(v == null ? `已把 ${targets.length} 条改成「未标卷」` : `已把 ${targets.length} 条标到第 ${v} 卷`, 'ok')
  }

  const batchSetType = async (t: string) => {
    if (readOnly || !config.typeFilter) return
    const key = config.typeFilter.key
    const targets = pickedRows()
    for (const r of targets) {
      await table.update(r.id!, { [key]: t, updatedAt: Date.now() } as never)
    }
    setPicked(new Set())
    toast(`已把 ${targets.length} 条改成「${t}」`, 'ok')
  }

  const batchDelete = async () => {
    const targets = pickedRows()
    let ok = 0
    for (const r of targets) {
      const id = await trashSetting(table.name as SettingTableName, r)
      if (id != null) ok++
    }
    setPicked(new Set())
    toast(`已把 ${ok} 条移入回收站，7 天内都能恢复`, 'ok')
  }

  const batchExport = () => {
    const targets = pickedRows()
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
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `${table.name}-选中 ${targets.length} 条.csv`
    a.click()
    URL.revokeObjectURL(url)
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
    try {
      const isJson = /\.json$/i.test(file.name) || /^[[{]/.test(text.trim())
      if (isJson) {
        const data = JSON.parse(text)
        incoming = (Array.isArray(data) ? data : [data]).filter((x) => x && typeof x === 'object')
      } else {
        const cells = parseCsv(text)
        if (cells.length < 2) throw new Error('表头之外没有数据行')
        const head = cells[0].map((h) => byLabel(h.trim()))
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

    let ok = 0
    let skipped = 0
    for (const raw of incoming) {
      const row = config.makeDefault(rows) as unknown as Record<string, unknown>
      for (const f of fields) {
        if (!(f.key in raw)) continue
        const v = coerceField(f, raw[f.key])
        if (v !== undefined) row[f.key] = v
      }
      if (!String(row[titleKey] ?? '').trim()) {
        skipped++
        continue
      }
      await table.add(row as T)
      ok++
    }
    setQuery('')
    setQuick('all')
    toast(
      ok > 0 ? `导入 ${ok} 条${skipped ? `，跳过 ${skipped} 条没名字的` : ''}` : `没有可导入的行${skipped ? `（${skipped} 条没名字）` : ''}`,
      ok > 0 ? 'ok' : 'error',
    )
  }

  const quickChips: { key: string; label: string; n: number }[] = [
    ...(hasVolume ? [{ key: 'no-volume', label: '未标卷', n: rows.filter((r) => (r as never as Record<string, unknown>).revealVolume == null).length }] : []),
    ...(unused ? [{ key: 'unused', label: '未引用', n: unused.size }] : []),
    { key: 'unnamed', label: '未命名', n: rows.filter((r) => !String((r as never as Record<string, unknown>)[titleKey] ?? '').trim()).length },
    {
      key: 'missing',
      label: '缺字段',
      n: rows.filter((r) => {
        const rec = r as never as Record<string, unknown>
        // 「缺字段」= 名字有了，但还能填的文字字段空着一个以上。
        // 不按必填规则算，因为设定本来就允许先写一半。
        const textKeys = fields.filter((f) => f.type === 'text' || f.type === 'textarea').map((f) => f.key)
        return String(rec[titleKey] ?? '').trim() && textKeys.some((k) => !String(rec[k] ?? '').trim())
      }).length,
    },
    ...(config.quickExtras ?? []).map((x) => ({
      key: x.key,
      label: x.label,
      n: rows.filter((r) => x.test(r as never as Record<string, unknown>)).length,
    })),
  ].filter((c) => c.n > 0 || c.key === quick)

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(300px,340px)_minmax(0,1fr)]">
      {/* 中栏：列表
          P2-E8：61 条名词时这张卡片会长到 3400px，把「＋加一个」顶到第二屏去。
          桌面端给它一个视口内的高度上限，列表自己在里面滚，搜索框和新增按钮就永远在第一屏。 */}
      <div className="flex min-h-0 flex-col rounded-xl border border-line bg-surface lg:sticky lg:top-2 lg:max-h-[calc(100vh-9rem)] lg:self-start">
        <div className="space-y-2 border-b border-line px-2.5 py-2">
          <div className="flex items-center gap-1.5">
            <Input
              placeholder="搜索…名称 / 别名 / 定义 / 备注"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="h-8 min-w-0 flex-1"
              aria-label="搜索这一栏"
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
                <button
                  type="button"
                  onClick={() => importRef.current?.click()}
                  title="导入 CSV / JSON：CSV 表头写字段名，JSON 写字段 key"
                  className="inline-flex h-8 shrink-0 items-center rounded-md border border-line px-2 text-small text-ink-soft hover:border-ink-soft/35 hover:text-ink"
                >
                  导入
                </button>
              </>
            )}
            <button
              type="button"
              onClick={cycleDensity}
              title={`密度：${DENSITY_LABEL[density]}（D 切换）`}
              className="inline-flex h-8 shrink-0 items-center rounded-md border border-line px-2 text-small text-ink-soft hover:border-ink-soft/35 hover:text-ink"
            >
              {DENSITY_LABEL[density]}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {config.typeFilter && (
              <Select
                value={typeVal}
                onChange={(e) => setTypeVal(e.target.value)}
                className="h-7 max-w-32 text-small"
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
            <button
              type="button"
              aria-pressed={quick === 'all'}
              onClick={() => setQuick('all')}
              className={`inline-flex h-7 items-center rounded-md border px-2 text-small ${
                quick === 'all' ? 'border-brand/40 bg-brand/8 text-brand' : 'border-line text-ink-soft hover:text-ink'
              }`}
            >
              全部 {rows.length}
            </button>
            {quickChips.map((c) => (
              <button
                key={c.key}
                type="button"
                aria-pressed={quick === c.key}
                onClick={() => setQuick((v) => (v === c.key ? 'all' : c.key))}
                className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-small ${
                  quick === c.key
                    ? 'border-warn-line-strong bg-warn-bg text-warn-ink'
                    : 'border-line text-ink-soft hover:border-ink-soft/35 hover:text-ink'
                }`}
              >
                {c.label}
                <span className="tabular-nums opacity-80">{c.n}</span>
              </button>
            ))}
            <span className="ml-auto text-small tabular-nums text-ink-soft">
              {visible.length}/{rows.length}
            </span>
          </div>
          {!readOnly && (
            <Btn size="sm" onClick={() => void add()} className="w-full justify-center">
              + {config.addLabel}
            </Btn>
          )}
        </div>

        <div
          ref={listRef}
          role="listbox"
          aria-label={config.addLabel}
          tabIndex={0}
          onKeyDown={onListKey}
          className="thin-scroll min-h-[240px] flex-1 overflow-y-auto p-1 outline-none focus-visible:ring-2 focus-visible:ring-brand/30"
        >
          {visible.length === 0 ? (
            <div className="p-3">
              <EmptyHint>
                {query.trim()
                  ? `没搜到「${query.trim()}」—— 换个词，或清空搜索看全部。`
                  : quick !== 'all'
                    ? '这个筛选下没有条目 —— 切回「全部」看看。'
                    : (config.empty ?? '还没有内容。先加一条，别急着填满。')}
              </EmptyHint>
            </div>
          ) : (
            visible.map((r) => {
              const rec = r as unknown as Record<string, unknown>
              const on = r.id === selected
              const checked = r.id != null && picked.has(r.id)
              const name = String(rec[titleKey] ?? '')
              const summary = config.summary?.(r) ?? ''
              return (
                <div
                  key={r.id}
                  role="option"
                  aria-selected={on}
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
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className={`truncate text-small ${name ? 'text-ink' : 'text-ink-soft/70'}`}>
                        <Highlight text={name || '未命名'} q={query} />
                      </span>
                      {config.badge?.(r)}
                    </div>
                    {density !== 'tight' && summary && (
                      <div className={`mt-0.5 truncate ${density === 'comfy' ? 'text-small' : 'text-micro'} text-ink-soft/85`}>
                        <Highlight text={summary} q={query} />
                      </div>
                    )}
                  </div>
                  {refs && r.id != null && (
                    <span
                      title={
                        refs.get(r.id)
                          ? `正文里 ${refs.get(r.id)!.chapters} 章用到，共 ${refs.get(r.id)!.total} 次`
                          : '正文里一次都没出现'
                      }
                      className={`mt-1 shrink-0 rounded px-1 text-micro tabular-nums ${
                        refs.get(r.id) ? 'text-ink-soft/85' : 'text-warn-ink-soft/80'
                      }`}
                    >
                      {refs.get(r.id) ? `引${refs.get(r.id)!.total}` : '0引'}
                    </span>
                  )}
                  {hasVolume && (
                    <span
                      title={rec.revealVolume == null ? '还没标释放卷' : `第 ${rec.revealVolume} 卷释放`}
                      className={`mt-1 shrink-0 rounded px-1 text-micro tabular-nums ${
                        rec.revealVolume == null ? 'text-warn-ink-soft/80' : 'text-ink-soft'
                      }`}
                    >
                      {rec.revealVolume == null ? '—' : `卷${rec.revealVolume}`}
                    </span>
                  )}
                </div>
              )
            })
          )}
        </div>

        {!readOnly && visible.length > 4 && (
          <div className="border-t border-line p-2">
            <Btn size="sm" onClick={() => void add()} className="w-full justify-center border-dashed">
              + {config.addLabel}
            </Btn>
          </div>
        )}
        {selectedCount > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-line bg-paper/60 px-2 py-1.5 text-small text-ink-soft">
            <span className="tabular-nums">已选 {selectedCount} 条</span>
            {hasVolume && (
              <span className="flex items-center gap-1">
                标卷
                <Select
                  aria-label="批量标释放卷"
                  defaultValue=""
                  onChange={(e) => void batchSetVolume(e.target.value === '' ? null : Number(e.target.value))}
                  className="h-7 w-20 text-small"
                >
                  <option value="">—</option>
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((v) => (
                    <option key={v} value={v}>
                      第 {v} 卷
                    </option>
                  ))}
                </Select>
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
              onClick={() => setPicked(new Set())}
              className="ml-auto underline decoration-line underline-offset-2 hover:text-ink"
            >
              清空
            </button>
          </div>
        )}
      </div>

      {/* 右栏：详情 */}
      <div className="min-w-0 space-y-3">
        {config.hint && <p className="px-0.5 text-small leading-relaxed text-ink-soft">{config.hint}</p>}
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
            onPickSibling={pickSibling}
            refs={selectedRow.id != null ? refs?.get(selectedRow.id) : undefined}
            onOpenChapter={onOpenChapter}
            guard={
              config.validateField
                ? (key, value) => config.validateField!(key, value, selectedRow)
                : undefined
            }
            aside={config.detailAside?.(selectedRow)}
          />
        ) : (
          <EmptyHint>左边选一条，这里才会展开字段 —— 列表负责找，详情负责改。</EmptyHint>
        )}
      </div>
    </div>
  )
}

export { DENSITY_LABEL }
