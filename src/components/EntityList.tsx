import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Table } from 'dexie'
import type { ReactNode } from 'react'
import type { ID } from '../db/types'
import { Badge, Btn, Checkbox, EmptyHint, Input, Select, Textarea } from './ui'
import { TagInput } from './TagInput'
import { ConfirmButton } from './ConfirmButton'

export interface FieldDef {
  key: string
  label: string
  type: 'text' | 'textarea' | 'tags' | 'select' | 'number' | 'chapter' | 'checkbox'
  options?: readonly string[]
  placeholder?: string
  /** 占满整行 */
  wide?: boolean
}

export interface RowLike {
  id?: ID
  projectId: ID
  createdAt: number
  updatedAt: number
}

const sortKey = (r: RowLike): number => {
  const rec = r as unknown as Record<string, unknown>
  const v = rec.order ?? rec.index
  return typeof v === 'number' ? v : r.createdAt
}

/* ---------------- 单卡片 ---------------- */

function EntityCard<T extends RowLike>({
  row,
  table,
  fields,
  badge,
  titleKey,
  onDelete,
}: {
  row: T
  table: Table<T, number>
  fields: FieldDef[]
  badge?: (draft: T) => ReactNode
  titleKey?: string
  onDelete: () => void
}) {
  const [draft, setDraft] = useState<T>(row)
  const pending = useRef<Record<string, unknown>>({})
  const timer = useRef<number | undefined>(undefined)
  const dirty = useRef(false)

  useEffect(() => {
    if (!dirty.current) setDraft(row)
  }, [row])

  useEffect(() => () => window.clearTimeout(timer.current), [])

  const patch = (key: string, val: unknown) => {
    setDraft((d) => ({ ...d, [key]: val }) as T)
    pending.current = { ...pending.current, [key]: val }
    dirty.current = true
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(async () => {
      const changes = { ...pending.current, updatedAt: Date.now() }
      pending.current = {}
      // Dexie 的 UpdateSpec 对泛型 Partial<T> 不友好，这里收窄到键值对
      const update = table.update as unknown as (
        key: number,
        changes: Record<string, unknown>,
      ) => Promise<number>
      await update(row.id!, changes)
      dirty.current = false
    }, 350)
  }

  const titleValue = titleKey ? String((draft as unknown as Record<string, unknown>)[titleKey] ?? '') : ''

  return (
    <div className="rounded-xl border border-line bg-surface">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-semibold text-ink">
            {titleValue || <span className="font-normal text-ink-soft/85">未命名</span>}
          </span>
          {badge?.(draft)}
        </div>
        <ConfirmButton
          onConfirm={onDelete}
          title="删除这一条"
          className="inline-flex h-6 shrink-0 items-center rounded-md px-1.5 text-[11px] text-ink-soft/85 transition-[color,background-color,border-color,box-shadow,transform,opacity] hover:bg-red-50 hover:text-red-600"
          confirmClassName="inline-flex h-6 shrink-0 items-center rounded-md px-1.5 text-[11px] font-medium text-red-700 hover:bg-red-100"
        >
          删除
        </ConfirmButton>
      </div>
      <div className="grid gap-3 p-4 sm:grid-cols-2">
        {fields.map((f) => (
          <div key={f.key} className={f.wide ? 'sm:col-span-2' : undefined}>
            <span className="mb-1 block text-[11px] font-medium text-ink-soft">{f.label}</span>
            {renderField(f, (draft as unknown as Record<string, unknown>)[f.key], (v) => patch(f.key, v))}
          </div>
        ))}
      </div>
    </div>
  )
}

function renderField(
  f: FieldDef,
  value: unknown,
  onChange: (v: unknown) => void,
): ReactNode {
  switch (f.type) {
    case 'textarea':
      return (
        <Textarea
          grow
          rows={1}
          value={String(value ?? '')}
          placeholder={f.placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
      )
    case 'tags':
      return <TagInput value={(value as string[]) ?? []} onChange={onChange} />
    case 'select':
      return (
        <Select value={String(value ?? '')} onChange={(e) => onChange(e.target.value)}>
          <option value="">未选</option>
          {f.options?.map((o) => (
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
          value={value == null || value === '' ? '' : String(value)}
          placeholder={f.placeholder}
          onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        />
      )
    case 'checkbox':
      return (
        <label className="flex items-center gap-2 py-2 text-xs text-ink">
          <Checkbox checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} />
          {f.placeholder ?? '是'}
        </label>
      )
    default:
      return (
        <Input
          value={String(value ?? '')}
          placeholder={f.placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
      )
  }
}

/* ---------------- 列表 ---------------- */

export function EntityList<T extends RowLike>({
  table,
  projectId,
  fields,
  makeDefault,
  badge,
  titleKey,
  addLabel = '新增一条',
  empty,
  hint,
  searchable,
  filter,
}: {
  table: Table<T, number>
  projectId: ID
  fields: FieldDef[]
  makeDefault: (rows: T[]) => Omit<T, 'id'>
  badge?: (draft: T) => ReactNode
  titleKey?: string
  addLabel?: string
  empty?: ReactNode
  hint?: ReactNode
  /** 顶部搜索框：按全部字段文本模糊匹配 */
  searchable?: boolean
  /** 按某字段下拉筛选（配合 options） */
  filter?: { key: string; label: string; options: readonly string[] }
}) {
  const rows = useLiveQuery(
    () => table.where('projectId').equals(projectId).toArray(),
    [table, projectId],
  )
  const [query, setQuery] = useState('')
  const [filterVal, setFilterVal] = useState('')

  if (!rows) return <div className="h-24 animate-pulse rounded-xl bg-paper-deep" />

  const q = query.trim().toLowerCase()
  const visible = [...rows]
    .sort((a, b) => sortKey(a) - sortKey(b))
    .filter((r) => {
      const rec = r as unknown as Record<string, unknown>
      if (filter && filterVal && String(rec[filter.key] ?? '') !== filterVal) return false
      if (q) {
        const hay = fields.map((f) => String(rec[f.key] ?? '')).join(' ').toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })

  const add = async () => {
    await table.add(makeDefault(rows) as T)
  }

  const toolBar = searchable || filter
  return (
    <div className="space-y-3">
      {toolBar && (
        <div className="flex flex-wrap gap-2">
          {filter && (
            <Select
              value={filterVal}
              onChange={(e) => setFilterVal(e.target.value)}
              className="max-w-40"
            >
              <option value="">全部{filter.label}</option>
              {filter.options.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </Select>
          )}
          {searchable && (
            <Input
              placeholder="搜索…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="max-w-56"
            />
          )}
        </div>
      )}
      {hint && <p className="text-xs leading-relaxed text-ink-soft">{hint}</p>}
      {visible.length === 0 ? (
        <EmptyHint>{empty ?? '还没有内容。先加一条，别急着填满。'}</EmptyHint>
      ) : (
        <div className="space-y-3">
          {visible.map((row) => (
            <EntityCard
              key={row.id}
              row={row}
              table={table}
              fields={fields}
              badge={badge}
              titleKey={titleKey}
              onDelete={() => table.delete(row.id!)}
            />
          ))}
        </div>
      )}
      <Btn onClick={add} className="w-full border-dashed">
        + {addLabel}
      </Btn>
    </div>
  )
}

export function RevealBadge({ value }: { value: number | null }) {
  if (value == null) return <Badge tone="muted">未释放</Badge>
  return <Badge tone="brand">第 {value} 卷揭露</Badge>
}
