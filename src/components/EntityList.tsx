import { useEffect, useId, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Table } from 'dexie'
import type { ReactNode } from 'react'
import type { ID, SettingTableName, CharacterRow } from '../db/types'
import { toast } from '../lib/toast'
import { noteError } from '../lib/errorLog'
import { clearSaveState, markSaveError, markSaved, markSaving, saveLabel, useSaveStatus } from '../lib/saveStatus'
import { clampVolume, isVolumeKey } from '../lib/volume'
import { restoreSetting, settingTableLabel, trashSetting } from '../lib/trash'
import { Badge, Btn, Checkbox, EmptyHint, Input, Select, Textarea } from './ui'
import { trackField } from '../lib/fieldTarget'
import { insertIntoField } from '../lib/fieldInsert'
import { TagInput } from './TagInput'
import { ConfirmButton } from './ConfirmButton'
import { CharacterPicker } from './CharacterPicker'
import { WINDOW_INIT, nextShown, remaining, windowLabel } from '../lib/listWindow'

export interface FieldDef {
  key: string
  label: string
  type:
    | 'text'
    | 'textarea'
    | 'tags'
    | 'select'
    | 'number'
    | 'chapter'
    | 'positiveInt'
    | 'checkbox'
    | 'character-picker'
    /** 从另一张表来的选择器（如人物 → 势力）：options 由调用方按当前项目数据注入 */
    | 'faction'
  options?: readonly string[]
  placeholder?: string
  /** 占满整行 */
  wide?: boolean
  /**
   * 字段分组标题（B9 / C-P1-6）：同名连续渲染成一个小节，可折叠。
   * 不传 = 老行为（14 项平铺在 868px 的卡里）。
   */
  group?: string
  /**
   * 成对字段：left 与紧邻的 right 合成一行两格（起始章–结束章、故事天起–止）。
   * grid-cols-2 的顺序流会把「必须一起读的两个数字」拆到两行两端，这里单独占一整行。
   */
  pair?: 'left' | 'right'
  /** 必填：空着时那一格出黄框 + 标「必填」（三件套用） */
  required?: boolean
  /** number / chapter 的最小值与步长；chapter 默认 1 / 1 */
  min?: number
  max?: number
  step?: number
}

export type FieldType = FieldDef['type']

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

/** rowAside 拿到的「当前能插素材的那一格」：作者还没点过字段时是 undefined */
export type RowFieldAside = { key: string; label: string; insert: (block: string) => boolean }
const toneClass = (tone: 'muted' | 'ok' | 'warn' | 'busy'): string =>
  tone === 'warn'
    ? 'text-danger-ink'
    : tone === 'ok'
      ? 'text-brand/100'
      : tone === 'busy'
        ? 'text-ink-soft'
        : 'text-ink-soft/85'

/* ---------------- 单卡片 ---------------- */

function EntityCard<T extends RowLike>({
  row,
  table,
  fields,
  badge,
  titleKey,
  readOnly,
  onDelete,
  onReorder,
  canUp,
  canDown,
  cardId,
  collapsible,
  open,
  onToggleOpen,
  bulk,
  selected,
  onToggleSelect,
  characters,
  rowExtra,
  rowAside,
  insertable,
  derive,
  deleteNote,
  focus,
  subtitle,
  rowAsideOnHover,
}: {
  row: T
  table: Table<T, number>
  fields: FieldDef[]
  badge?: (draft: T) => ReactNode
  titleKey?: string
  readOnly: boolean
  /** 卡片字段区下方的附加内容（如「跳到正文第 N 章」链接）；拿到当前草稿 */
  rowExtra?: (draft: T) => ReactNode
  /**
   * 卡片底部可写区（如大纲页的「取素材」）：
   * 和 rowExtra 的区别是它也拿到 patch，能把这卡自己的字段改掉（走同一条草稿→落盘通道）
   */
  rowAside?: (draft: T, patch: (key: string, value: unknown) => void, field?: RowFieldAside) => ReactNode
  /** 哪些字段类型允许插素材；人物卡只放开 textarea，短字段插整条素材会挤成一行 */
  insertable?: FieldType[]
  onDelete: () => Promise<void>
  /** 上移 / 下移；不传则卡片不显示排序按钮 */
  onReorder?: (dir: -1 | 1) => void
  canUp: boolean
  canDown: boolean
  /** 卡片锚点 id，供命令面板 / 路由 hash 滚动定位 */
  cardId?: string
  /** 卡片可折叠正文区；不传则常驻展开 */
  collapsible?: boolean
  /** 展开与否由列表统一管：工具条要能一次收起三十张 */
  open?: boolean
  onToggleOpen?: () => void
  /** 批量选择：头部显示复选框 */
  bulk?: boolean
  selected?: boolean
  onToggleSelect?: () => void
  /** character-picker 字段候选项 */
  characters?: CharacterRow[]
  /**
   * 某个字段写入时顺带补别的列（如「阵营」选了势力名，同时写 factionId）；
   * 返回的对象和这次改动一起进草稿、一起落库，不额外发一次写请求
   */
  derive?: (key: string, value: unknown, draft: T) => Partial<T> | void
  /** 删除这一步的后果说明（如「还会从 3 章里摘掉他」）；arm 后显示 */
  deleteNote?: string
  /** 从别的页面点进来定位到这一张：描一圈边 */
  focus?: boolean
  /** 标题后的一行小字（如卷状态）：从徽章位挪出来，收起态也看得见 */
  subtitle?: (draft: T) => ReactNode
  /** 底部可写区只在鼠标停到这张卡上时露出来（低频入口不该常驻一行） */
  rowAsideOnHover?: boolean
}) {
  const [draft, setDraft] = useState<T>(row)
  // 「刚才碰过哪一格」：设定页那套 keep / set / clear 判定搬到卡片里，规则在 src/lib/fieldTarget.ts
  const lastField = useRef<{ key: string; el: HTMLElement } | null>(null)
  const [lastFieldKey, setLastFieldKey] = useState('')
  const insertableTypes = insertable ?? (['text', 'textarea'] as FieldType[])
  const lastFieldLabel = fields.find((f) => f.key === lastFieldKey)?.label ?? null
  const insertIntoLast = (block: string) => {
    const f = lastField.current
    return f ? insertIntoField(f.el, block) : false
  }
  // 常驻展开的页面（不传 collapsible）照旧；能收起的页面由列表决定
  const isOpen = collapsible ? Boolean(open) : true
  // 字段名是 <span>，控件是兄弟节点：不显式指过去，读屏只会念「编辑框」
  const uid = useId()
  // chapter / positiveInt / 卷次都是「从 1 起的整数」：入口与入库前都过一遍 clampVolume
  const intKeys = new Set(
    fields.filter((f) => f.type === 'chapter' || f.type === 'positiveInt').map((f) => f.key),
  )
  const sanitizeKey = (key: string) => isVolumeKey(key) || intKeys.has(key)
  // 字段分组（B9 / C-P1-6）：同名相邻字段并成一个小节，卡片从「14 项平铺 868px」变成 5 个可折叠小节
  const hasValue = (v: unknown) =>
    Array.isArray(v) ? v.length > 0 : v == null ? false : typeof v === 'string' ? v.trim() !== '' : true
  const fieldGroups: { key: string; fields: FieldDef[] }[] = []
  for (const f of fields) {
    const key = f.group ?? ''
    const hit = fieldGroups.find((g) => g.key === key)
    if (hit) hit.fields.push(f)
    else fieldGroups.push({ key, fields: [f] })
  }
  // 只记「点过」的组：默认开着的组（三件套）被收起来也能记住
  const [groupFlip, setGroupFlip] = useState<Record<string, boolean>>({})
  const groupDefaultOpen = (key: string) => key.startsWith('三件套')
  const groupOpen = (key: string) => (groupFlip[key] ? !groupDefaultOpen(key) : groupDefaultOpen(key))
  const toggleGroup = (key: string) => setGroupFlip((prev) => ({ ...prev, [key]: !prev[key] }))
  const renderOne = (f: FieldDef) => {
    const labelId = `${uid}-${f.key}`
    const empty = !hasValue((draft as unknown as Record<string, unknown>)[f.key])
    // 必填没写：整格黄框 —— 光靠标签上的两个字，作者扫卡时看不见
    const warn = Boolean(f.required) && empty
    return (
      <div
        key={f.key}
        data-testid={warn ? `nf-req-missing-${f.key}` : undefined}
        data-field={f.key}
        className={`${f.wide ? 'col-span-2' : ''} ${warn ? 'rounded-lg px-2 py-1.5 ring-1 ring-warn-line-strong' : ''}`}
      >
        <span id={labelId} className="mb-1 flex items-center gap-1.5 text-small font-medium text-ink-soft">
          {f.label}
          {f.required && (
            <span className={warn ? 'rounded bg-warn-bg px-1 text-warn-ink-soft' : 'text-ink-soft/60'}>必填</span>
          )}
        </span>
        {renderField(
          f,
          (draft as unknown as Record<string, unknown>)[f.key],
          (v) => patch(f.key, v),
          labelId,
          readOnly,
          characters,
        )}
      </div>
    )
  }
  /** 成对字段占一整行两格；单字段照旧（其余表不传 pair，不受影响） */
  const renderCells = (list: FieldDef[]) =>
    list.map((f, i) => {
      if (f.pair === 'right' && i > 0 && list[i - 1].pair === 'left') return null
      if (f.pair === 'left' && list[i + 1]?.pair === 'right') {
        return (
          <div key={`pair-${f.key}`} className="col-span-2 grid gap-3 grid-cols-2">
            {renderOne(f)}
            {renderOne(list[i + 1])}
          </div>
        )
      }
      return renderOne(f)
    })
  const pending = useRef<Record<string, unknown>>({})
  const timer = useRef<number | undefined>(undefined)
  const dirty = useRef(false)
  // 用 ref 存一份「立刻落库」的函数：卸载清理里拿到的是最后一次渲染的闭包
  const flush = useRef<() => Promise<void>>(async () => {})
  // 存不进去只提示一次，别每 350ms 弹一条
  const warned = useRef(false)
  const saveEntry = useSaveStatus((s) => s.map[`${table.name}:${row.id ?? 'new'}`])
  const label = saveLabel(saveEntry)

  useEffect(() => {
    if (!dirty.current) setDraft(row)
  }, [row])

  const titleValue = titleKey ? String((draft as unknown as Record<string, unknown>)[titleKey] ?? '') : ''
  // 卷记录有 index：卷名留空时标题回退「第 N 卷」，避免徽章再重复一遍卷号
  const titleIndex = typeof (draft as Record<string, unknown>).index === 'number' ? (draft as Record<string, unknown>).index : undefined

  const commit = async () => {
    window.clearTimeout(timer.current)
    const id = row.id
    // 入库前再兜一道：旧草稿 / 脚本绕过输入框时，章节号与卷次同样洗干净
    const raw = { ...pending.current }
    const changes: Record<string, unknown> = {}
    for (const k of Object.keys(raw)) changes[k] = sanitizeKey(k) ? clampVolume(raw[k]) : raw[k]
    if (id == null || Object.keys(changes).length === 0) return
    if (readOnly) {
      // 只读身份下不该有点得到的输入框；真被脚本改了也不许落库
      pending.current = {}
      return
    }
    pending.current = {}
    try {
      // 必须作为 table 的方法调用：抠出来再调会丢 this，Dexie 内部读 this.where 直接抛
      // Dexie 的 UpdateSpec 对泛型 Partial<T> 不友好，这里收窄到键值对
      await table.update(id, { ...changes, updatedAt: Date.now() } as never)
      warned.current = false
      markSaved(table.name, id)
      // 保存期间又输入了，就别把 dirty 清掉，否则 liveQuery 会把新输入覆盖回去
      if (Object.keys(pending.current).length === 0) dirty.current = false
    } catch (err) {
      // 没写进去就把改动放回队列，下一次输入 / 点重试还会再写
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
      // 切页 / 卸载也要把没到 350ms 的那批写掉
      flushNow()
      // 卡片不在了，页头不该继续挂着它的「保存中」
      window.setTimeout(() => clearSaveState(table.name, row.id), 1000)
    }
  }, [])

  const patch = (key: string, val: unknown) => {
    if (readOnly) return
    // 卷次 / 章节号在入口就洗干净：-1 / 1.5 / 0 这类值连进草稿的机会都不给
    const next = sanitizeKey(key) ? clampVolume(val) : val
    // 附带列（factionId 这类）跟主字段同一批进草稿、同一批待写，避免半条数据落库
    const extra = derive?.(key, next, draft) ?? {}
    setDraft((d) => ({ ...d, [key]: next, ...extra }) as T)
    pending.current = { ...pending.current, [key]: next, ...extra }
    dirty.current = true
    markSaving(table.name, row.id)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void flush.current(), 350)
  }

  const del = async () => {
    if (readOnly || row.id == null) return
    clearSaveState(table.name, row.id)
    await onDelete()
  }

  return (
    <div
      id={cardId}
      className={`group rounded-xl border bg-surface ${
        focus ? 'border-brand/45 ring-2 ring-brand/25' : 'border-line'
      }`}
      onFocusCapture={(e) => {
        const t = trackField(e.target, (k) => {
          const def = fields.find((f) => f.key === k)
          if (!def) return 'unknown'
          return insertableTypes.includes(def.type) ? 'text' : 'other'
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
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-line px-4 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {bulk && (
            <Checkbox
              checked={Boolean(selected)}
              onChange={onToggleSelect}
              aria-label={`选择${titleValue || '这一条'}`}
            />
          )}
          <span
            className={`min-w-0 break-words text-sm font-semibold text-ink ${
              collapsible ? 'cursor-pointer select-none' : undefined
            }`}
            onClick={collapsible ? onToggleOpen : undefined}
          >
            {titleValue || (titleIndex != null ? `第 ${titleIndex} 卷` : <span className="font-normal text-ink-soft/85">未命名</span>)}
          </span>
          {subtitle?.(draft)}
          {badge?.(draft)}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          {collapsible && (
            <button
              type="button"
              aria-label={isOpen ? `折叠「${titleValue || '未命名'}」` : `展开「${titleValue || '未命名'}」`}
              aria-expanded={isOpen}
              onClick={onToggleOpen}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-small text-ink-soft/85 transition hover:bg-paper-deep hover:text-ink"
            >
              {isOpen ? '▾' : '▸'}
            </button>
          )}
          {label.text && (
            <span aria-live="polite" className={`text-small tabular-nums ${toneClass(label.tone)}`}>
              {label.text}
            </span>
          )}
          {onReorder && !readOnly && (
            <span className="flex items-center gap-2.5">
              <button
                type="button"
                aria-label="上移"
                disabled={!canUp}
                onClick={() => onReorder(-1)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-small text-ink-soft/85 transition hover:bg-paper-deep hover:text-ink disabled:cursor-not-allowed disabled:opacity-35"
              >
                ↑
              </button>
              <button
                type="button"
                aria-label="下移"
                disabled={!canDown}
                onClick={() => onReorder(1)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-small text-ink-soft/85 transition hover:bg-paper-deep hover:text-ink disabled:cursor-not-allowed disabled:opacity-35"
              >
                ↓
              </button>
            </span>
          )}
          {!readOnly && (
            <ConfirmButton
              onConfirm={del}
              // 一页十几条，「×」对读屏是同一个词；带上条目名（P1-B3）
              itemName={titleValue || '未命名'}
              detail={deleteNote}
              title="删除这一条？（可在回收站恢复 7 天）"
              // 收起态 30 张卡各挂一个「删除」= 一列红字噪声；只在该卡被指到 / 键盘聚焦时露出来。
              // 宽度固定 28px：显形只是 opacity 变化，不会把右边的图标挤走（E2）
              className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-small leading-none text-ink-soft/85 transition-[color,background-color,border-color,box-shadow,transform,opacity] hover:bg-danger-bg hover:text-danger-ink ${
                collapsible && !isOpen ? 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100' : ''
              }`}
              confirmClassName="inline-flex h-7 shrink-0 items-center justify-center rounded-md px-2 text-small font-medium text-danger-ink hover:bg-danger-bg-strong"
              confirmText="确认"
            >
              ✕
            </ConfirmButton>
          )}
        </div>
      </div>
      {isOpen && (
        <div className="space-y-2 p-4">
          {fieldGroups.map((g) => {
            const filled = g.fields.filter((f) => hasValue((draft as unknown as Record<string, unknown>)[f.key])).length
            const missingRequired = g.fields.filter(
              (f) => f.required && !hasValue((draft as unknown as Record<string, unknown>)[f.key]),
            ).length
            // 没分组的字段照老样子平铺（别的表还在用这个组件）
            if (!g.key) return <div key="flat" className="grid gap-3 grid-cols-2">{renderCells(g.fields)}</div>
            const open = groupOpen(g.key)
            return (
              <div key={g.key} data-testid={`nf-group-${g.key}`} className="rounded-lg border border-line/80">
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => toggleGroup(g.key)}
                  className="min-h-7 flex w-full flex-wrap items-center gap-x-2 gap-y-1 px-2.5 py-1.5 text-left transition-colors hover:bg-paper/60"
                >
                  <span className="w-3 text-small text-ink-soft">{open ? '▾' : '▸'}</span>
                  <span className="text-small font-medium text-ink">{g.key}</span>
                  <span className="text-small tabular-nums text-ink-soft/85">
                    {filled}/{g.fields.length}
                  </span>
                  {missingRequired > 0 && (
                    <span className="text-small text-warn-ink-soft">缺 {missingRequired} 项必填</span>
                  )}
                </button>
                {open && <div className="grid gap-3 px-2.5 pb-2.5 pt-1 grid-cols-2">{renderCells(g.fields)}</div>}
              </div>
            )
          })}
        </div>
      )}
      {open && rowExtra?.(draft)}
      {open && rowAside && (
        <div
          className={
            rowAsideOnHover
              ? 'opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100'
              : undefined
          }
        >
          {rowAside(draft, patch, { key: lastFieldKey, label: lastFieldLabel ?? '', insert: insertIntoLast })}
        </div>
      )}
    </div>
  )
}

function renderField(
  f: FieldDef,
  value: unknown,
  onChange: (v: unknown) => void,
  labelId: string,
  readOnly: boolean,
  characters?: CharacterRow[],
): ReactNode {
  const ro = readOnly ? { disabled: true } : {}
  switch (f.type) {
    case 'textarea':
      return (
        <Textarea
          grow
          rows={1}
          aria-labelledby={labelId}
          value={String(value ?? '')}
          placeholder={f.placeholder}
          onChange={(e) => onChange(e.target.value)}
          {...ro}
        />
      )
    case 'tags':
      return (
        <TagInput
          aria-labelledby={labelId}
          value={(value as string[]) ?? []}
          onChange={onChange}
          disabled={readOnly}
        />
      )
    case 'character-picker': {
      const picked = (value as ID[]) ?? []
      if (readOnly) {
        const names = (characters ?? [])
          .filter((c) => c.id != null && picked.includes(c.id))
          .map((c) => c.name)
        return <span className="block py-1 text-small text-ink-soft">{names.length ? names.join('、') : '—'}</span>
      }
      return (
        <CharacterPicker
          characters={characters ?? []}
          value={picked}
          onChange={(next) => onChange(next)}
          label={f.label}
        />
      )
    }
    case 'faction': {
      // 名字是自由文本时代留下的历史值：既不吞掉，也不装作认识 —— 摆成一条「表里没有」的选项
      const cur = String(value ?? '').trim()
      const opts = f.options ?? []
      const ghost = cur !== '' && !opts.includes(cur)
      return (
        <>
          <Select
            aria-labelledby={labelId}
            value={cur}
            onChange={(e) => onChange(e.target.value)}
            {...ro}
          >
            <option value="">未挂靠</option>
            {ghost && <option value={cur}>{cur}（势力表里没有）</option>}
            {opts.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </Select>
          {ghost ? (
            <p className="mt-1 text-small leading-relaxed text-danger-ink">
              「{cur}」不在势力表里，势力页按名字反查不到这个人。选一条已有的，或先去「设定 › 势力」把这个势力建出来。
            </p>
          ) : opts.length === 0 ? (
            <p className="mt-1 text-small leading-relaxed text-ink-soft/85">
              势力表还是空的 —— 先在「设定 › 势力」建一条，这里才有得选。
            </p>
          ) : null}
        </>
      )
    }
    case 'select':
      return (
        <Select
          aria-labelledby={labelId}
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)}
          {...ro}
        >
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
    case 'positiveInt': {
      const positive = f.type === 'chapter' || f.type === 'positiveInt'
      return (
        <Input
          type="number"
          aria-labelledby={labelId}
          value={value == null || value === '' ? '' : String(value)}
          placeholder={f.placeholder}
          min={f.min ?? (positive ? 1 : undefined)}
          max={f.max}
          step={f.step ?? (positive ? 1 : undefined)}
          onChange={(e) => {
            if (e.target.value === '') return onChange(null)
            // 正整数只收整数：1.5 取整，-1 / 0 按「没填」处理
            onChange(positive ? clampVolume(e.target.value) : Number(e.target.value))
          }}
          {...ro}
        />
      )
    }
    case 'checkbox':
      return (
        <label className="flex items-center gap-2 py-2 text-small text-ink">
          <Checkbox checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} {...ro} />
          {f.placeholder ?? '是'}
        </label>
      )
    default:
      return (
        <Input
          aria-labelledby={labelId}
          value={String(value ?? '')}
          placeholder={f.placeholder}
          onChange={(e) => onChange(e.target.value)}
          {...ro}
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
  searchLabel = '搜索列表',
  filter,
  filterValue,
  onFilterChange,
  readOnly = false,
  initialFilter,
  onReorder,
  onAdd,
  onAddClick,
  cardId,
  collapsible,
  /** 默认收起：人物这种 30+ 张的页面，收起态只留标题行 + 徽章 */
  defaultCollapsed,
  idFilter,
  sortRows,
  bulk,
  characters,
  rowExtra,
  rowAside,
  rowAsideOnHover,
  subtitle,
  insertable,
  derive,
  deleteNote,
  afterDelete,
  focusId,
  bulkExtra,
  toolbarActions,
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
  /** 搜索框的无障碍名字（placeholder 不算名字，屏幕阅读器读不到） */
  searchLabel?: string
  /** 按某字段下拉筛选（配合 options） */
  filter?: { key: string; label: string; options: readonly string[] }
  /** 受控筛选值：配额卡点一下，这里跟着变（不传就是组件自己管） */
  filterValue?: string
  onFilterChange?: (v: string) => void
  /** 工具条最右侧的额外动作（如大纲页的「卷号归一」）：和筛选、搜索、展开状态同一行 */
  toolbarActions?: ReactNode
  /** 只读身份：输入禁用、无新增删除；写库前还有一道拦截 */
  readOnly?: boolean
  /** 卡片上移 / 下移回调；不传则不显示排序按钮 */
  onReorder?: (id: ID, dir: -1 | 1) => void
  /** 自定义新增：需要事务内重查序号防并发重复时传；不传走 table.add(makeDefault(rows)) */
  onAdd?: (rows: T[]) => Promise<void>
  /** 新增按钮改成开弹窗（人物档案弹窗就是走这条）：传了就不再直接塞一张空卡 */
  onAddClick?: () => void
  /** 从 URL 带进来的筛选：'no-volume' = 只看未标释放卷 */
  initialFilter?: string
  /** 卡片锚点 id 生成器；不传则卡片不带锚点 */
  cardId?: (row: T) => string
  /** 卡片可折叠正文区 */
  collapsible?: boolean
  /** 默认收起（配合 collapsible）：30 张卡不该一进来就全展开 */
  defaultCollapsed?: boolean
  /**
   * 只看这一批 id（体检条「三件套齐全 18/30」点进来的就是它）。
   * null / 不传 = 不过滤；空数组 = 故意的 0 张，别当成「不过滤」
   */
  idFilter?: ID[] | null
  /**
   * 外面的排序器（B9 / C-P1-10）：拿到「已按 order / createdAt 排好的」行，返回新顺序。
   * 传了就以它为准 —— 人物页要在「手动 / 功能位 / 首现章 / 姓名」之间切。
   */
  sortRows?: (rows: T[]) => T[]
  /** 批量选择：复选框 + 底部批量删除条 */
  bulk?: boolean
  /** character-picker 字段候选项 */
  characters?: CharacterRow[]
  /** 卡片底部附加内容；拿到当前草稿，可放跳转链接等 */
  rowExtra?: (draft: T) => ReactNode
  /** 卡片底部可写区：拿到当前草稿和 patch，能改这张卡自己的字段（走同一条落盘通道） */
  rowAside?: (draft: T, patch: (key: string, value: unknown) => void, field?: RowFieldAside) => ReactNode
  /** 底部可写区只在鼠标停到卡上时露出（见 EntityCard.rowAsideOnHover） */
  rowAsideOnHover?: boolean
  /** 标题后一行小字（见 EntityCard.subtitle） */
  subtitle?: (draft: T) => ReactNode
  /** 哪些字段类型允许插素材（见 EntityCard.insertable） */
  insertable?: FieldType[]
  /** 字段写入时的附带列（见 EntityCard.derive） */
  derive?: (key: string, value: unknown, draft: T) => Partial<T> | void
  /** 删除确认里摆出的后果（如「还会从 3 章里摘掉他」）；返回 null 就不显示 */
  deleteNote?: (row: T) => string | null
  /** 进回收站之后要跟着做的事（如把别人的 characterIds 里的他摘掉） */
  afterDelete?: (row: T) => void | Promise<void>
  /** 从别处带 ?id= 进来：自动滚到这张卡并描边（配合 cardId） */
  focusId?: ID
  /**
   * 批量条上的额外动作（C-P2-4：勾了几张就导成一张长图）。
   * 传函数而不是节点：里面要拿到「当前真正勾中的行」，页面自己不用再维护一份选中集。
   */
  bulkExtra?: (picked: T[]) => ReactNode
}) {
  const rows = useLiveQuery(
    () => table.where('projectId').equals(projectId).toArray(),
    [table, projectId],
  )
  const [query, setQuery] = useState('')
  const [filterVal, setFilterVal] = useState('')
  /**
   * 卡片的展开状态：集合里存的是「和默认不一样的」那些 id。
   * 默认收起（defaultCollapsed）时集合 = 展开的；默认展开时集合 = 收起的。
   * 这样两个按钮都只有一行逻辑，也不会在数据到达前就写死一批 id。
   */
  const [flipped, setFlipped] = useState<Set<ID>>(new Set())
  const isOpen = (id: ID) => (defaultCollapsed ? flipped.has(id) : !flipped.has(id))
  const toggleOpen = (id: ID) =>
    setFlipped((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const openCount = (list: T[]) => list.filter((r) => r.id != null && isOpen(r.id)).length
  const collapseAll = () =>
    setFlipped(defaultCollapsed ? new Set() : new Set(visible.map((r) => r.id!).filter((x) => x != null)))
  const expandAll = () =>
    setFlipped(defaultCollapsed ? new Set(visible.map((r) => r.id!).filter((x) => x != null)) : new Set())
  /** 有外面给的 filterValue 就以它为准，内部只负责兜底 */
  const fv = filterValue ?? filterVal
  const setFv = (v: string) => {
    setFilterVal(v)
    onFilterChange?.(v)
  }
  const [onlyUnmarked, setOnlyUnmarked] = useState(initialFilter === 'no-volume')
  const [selected, setSelected] = useState<Set<ID>>(new Set())
  const lastTrash = useRef<ID | null>(null)

  const toggleSelect = (id: ID) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  useEffect(() => {
    setOnlyUnmarked(initialFilter === 'no-volume')
  }, [initialFilter])

  /* 带 ?id= 进来：卡片渲染完把它滚进视野（只滚一次） */
  const scrolled = useRef<ID | null>(null)
  useEffect(() => {
    if (focusId == null || !cardId || scrolled.current === focusId) return
    const card = document.getElementById(cardId({ id: focusId } as T))
    if (!card) return
    scrolled.current = focusId
    card.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [focusId, cardId, rows?.length])

  /** Ctrl/Cmd+Z 撤销上一次删除：和 toast 上的「撤销」是同一件事 */
  useEffect(() => {
    if (readOnly) return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z' || e.shiftKey) return
      const el = e.target as HTMLElement | null
      const tag = el?.tagName.toLowerCase()
      // 输入框里的 Ctrl+Z 属于文字编辑，别抢
      if (tag === 'input' || tag === 'textarea' || el?.isContentEditable) return
      const id = lastTrash.current
      if (id == null) return
      e.preventDefault()
      lastTrash.current = null
      void restoreSetting(id).then((tbl) => {
        if (tbl) toast('已撤销删除', 'ok')
      })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [readOnly])

  const q = query.trim().toLowerCase()
  const hasVolume = fields.some((f) => f.key === 'revealVolume')
  const base = [...(rows ?? [])].sort((a, b) => sortKey(a) - sortKey(b))
  const visible = (sortRows ? sortRows(base) : base)
    .filter((r) => {
      const rec = r as unknown as Record<string, unknown>
      // 两边都 trim：配额统计是用 trim 过的值算的，这里不 trim 会「数字 2、筛出来 1」
      if (idFilter != null && !idFilter.includes(Number(r.id))) return false
      if (filter && fv && String(rec[filter.key] ?? '').trim() !== fv) return false
      if (onlyUnmarked && rec.revealVolume != null) return false
      if (q) {
        const hay = fields.map((f) => String(rec[f.key] ?? '')).join(' ').toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })

  /* 窗口化（C-P0-6）：30 人时 645 个控件、DOM 6914；先挂 40 张，滚到底再追加 40。
     张数变了（换筛选 / 搜索）就回到 40，避免「筛完只剩 3 张还挂着 40 张的空档」 */
  const [shown, setShown] = useState(WINDOW_INIT)
  useEffect(() => {
    setShown(WINDOW_INIT)
  }, [q, fv, onlyUnmarked, idFilter])

  /** 被 route 深链点名的卡一定要在 DOM 里，否则 scrollIntoView 找不到目标就永远不重试 */
  useEffect(() => {
    if (focusId == null) return
    const at = visible.findIndex((r) => r.id === focusId)
    if (at >= 0 && at >= shown) setShown(at + 1)
    // 深链点名的卡直接展开：滚过去看到一条折起来的标题行等于没到
    if (defaultCollapsed && at >= 0) setFlipped((prev) => (prev.has(focusId) ? prev : new Set(prev).add(focusId)))
  }, [focusId, shown, visible, defaultCollapsed])

  const moreRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = moreRef.current
    if (!el || shown >= visible.length) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setShown((v) => nextShown(v, visible.length))
      },
      { rootMargin: '600px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [shown, visible.length])

  // 骨架要长成「以后的样子」：三张卡的高度，不是一条 96px 的横杠。
  // 否则数据一到页面高度瞬间撑开，滚动位置归零（C-P1-12）
  if (!rows)
    return (
      <div className="space-y-3" aria-busy="true" aria-label="还在读这一栏">
        {[0, 1, 2].map((i) => (
          <div key={i} className="rounded-xl border border-line bg-surface">
            <div className="flex items-center gap-2 border-b border-line px-4 py-3">
              <div className="h-3.5 w-24 animate-pulse rounded bg-paper-deep" />
              <div className="h-3 w-12 animate-pulse rounded bg-paper-deep" />
            </div>
            <div className="space-y-3 p-4">
              <div className="h-9 animate-pulse rounded bg-paper-deep/70" />
              <div className="h-9 animate-pulse rounded bg-paper-deep/70" />
            </div>
          </div>
        ))}
      </div>
    )

  const add = async () => {
    if (readOnly) return
    if (onAdd) {
      await onAdd(rows)
      return
    }
    await table.add(makeDefault(rows) as T)
  }

  /** 删除 = 进回收站，并给 6 秒反悔窗口；Ctrl+Z 与 toast 上是同一条恢复路径 */
  const remove = async (row: T): Promise<void> => {
    if (readOnly || row.id == null) return
    const label = titleKey ? String((row as unknown as Record<string, unknown>)[titleKey] ?? '') : ''
    const id = await trashSetting(table.name as SettingTableName, row)
    if (id == null) return
    lastTrash.current = id
    // 先清理别处的挂靠，再提示：撤销只恢复档案，挂靠要重选（说在 deleteNote 里）
    await afterDelete?.(row)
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

  const showBar = searchable || filter || hasVolume || collapsible || !!toolbarActions

  /** 批量删除：逐条进回收站；撤销只兜底最近一条（与单删同一路径） */
  const bulkRemove = async () => {
    if (readOnly) return
    const picked = rows.filter((r) => r.id != null && selected.has(r.id))
    if (picked.length === 0) return
    for (const r of picked) {
      const id = await trashSetting(table.name as SettingTableName, r)
      if (id != null) {
        lastTrash.current = id
        await afterDelete?.(r)
      }
    }
    setSelected(new Set())
    toast(`已把 ${picked.length} 条移入回收站`, 'ok', {
      label: '撤销',
      run: () => {
        const id = lastTrash.current
        lastTrash.current = null
        if (id != null) void restoreSetting(id).then((tbl) => tbl && toast('已恢复', 'ok'))
      },
    })
  }
  return (
    <div className="space-y-3">
      {showBar && (
        <div className="flex flex-wrap items-center gap-2">
          {filter && (
            <Select
              value={fv}
              onChange={(e) => setFv(e.target.value)}
              className="max-w-40"
              aria-label={`按${filter.label}筛选`}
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
              aria-label={searchLabel}
              placeholder="搜索…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="max-w-56"
            />
          )}
          {hasVolume && (
            <button
              type="button"
              aria-pressed={onlyUnmarked}
              onClick={() => setOnlyUnmarked((v) => !v)}
              className={`min-h-7 inline-flex items-center rounded-lg border px-2.5 text-small transition-[color,background-color,border-color] ${
                onlyUnmarked
                  ? 'border-brand/45 bg-brand/8 text-brand'
                  : 'border-line text-ink-soft hover:border-ink-soft/60 hover:text-ink'
              }`}
            >
              只看未标卷
            </button>
          )}
          {collapsible && visible.length > 0 && (
            <span className="flex items-center gap-2 text-small text-ink-soft">
              <span className="tabular-nums" role="status" aria-live="polite">
                当前展开 {openCount(visible)} 张
              </span>
              <button
                type="button"
                onClick={collapseAll}
                disabled={openCount(visible) === 0}
                className="min-h-7 rounded-md border border-line px-2 py-0.5 transition-colors hover:border-ink-soft/60 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
              >
                全部收起
              </button>
              <button
                type="button"
                onClick={expandAll}
                disabled={openCount(visible) === visible.length}
                className="min-h-7 rounded-md border border-line px-2 py-0.5 transition-colors hover:border-ink-soft/60 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
              >
                全部展开
              </button>
            </span>
          )}
          {bulk && !readOnly && visible.length > 0 && (
            <span className="flex items-center gap-2 text-small text-ink-soft">
              <button
                type="button"
                onClick={() => setSelected(new Set(visible.map((r) => r.id!).filter((x) => x != null)))}
                disabled={selected.size >= visible.length}
                className="min-h-7 rounded-md border border-line px-2 py-0.5 transition-colors hover:border-ink-soft/60 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
              >
                全选当前 {visible.length} 张
              </button>
              {selected.size > 0 && <span className="tabular-nums">已选 {selected.size}</span>}
            </span>
          )}
          <span className="flex items-center gap-2 text-small text-ink-soft ml-auto">
            <span className="tabular-nums">
              {visible.length}/{rows.length}
            </span>
            {toolbarActions}
          </span>
        </div>
      )}
      {hint && <p className="text-small leading-relaxed text-ink-soft">{hint}</p>}
      {visible.length === 0 ? (
        <EmptyHint>
          {onlyUnmarked
            ? '这一栏没有缺释放卷的条目 —— 都标好了。'
            : filter && fv
              // 从配额卡点进来的 0 人：给一句能接着做的事，不是一片空白
              ? `「${fv}」现在一个人都没有 —— 点下面的「+ ${addLabel}」加一个，或者把上面那张配额卡再点一次看全部。`
              : (empty ?? '还没有内容。先加一条，别急着填满。')}
        </EmptyHint>
      ) : (
        <div className="space-y-3">
          {visible.slice(0, shown).map((row, i) => (
            <EntityCard
              key={row.id}
              row={row}
              table={table}
              fields={fields}
              badge={badge}
              titleKey={titleKey}
              readOnly={readOnly}
              onDelete={() => remove(row)}
              onReorder={onReorder ? (dir) => onReorder(row.id!, dir) : undefined}
              canUp={i > 0}
              canDown={i < visible.length - 1}
              cardId={cardId?.(row)}
              collapsible={collapsible}
              bulk={bulk && !readOnly}
              selected={row.id != null && selected.has(row.id)}
              onToggleSelect={() => row.id != null && toggleSelect(row.id)}
              characters={characters}
              rowExtra={rowExtra}
              rowAside={rowAside}
              rowAsideOnHover={rowAsideOnHover}
              subtitle={subtitle}
              insertable={insertable}
              derive={derive}
              deleteNote={deleteNote?.(row) ?? undefined}
              focus={focusId != null && row.id === focusId}
              open={row.id != null && isOpen(row.id)}
              onToggleOpen={() => row.id != null && toggleOpen(row.id)}
            />
          ))}
          {shown < visible.length && (
            <div ref={moreRef} className="flex items-center justify-center gap-2 py-2 text-small text-ink-soft">
              <span className="tabular-nums">{windowLabel(shown, visible.length)}</span>
              <button
                type="button"
                onClick={() => setShown((v) => nextShown(v, visible.length))}
                className="min-h-7 rounded-md border border-line px-2 py-0.5 transition-colors hover:border-ink-soft/60 hover:text-ink"
              >
                再显示 {remaining(shown, visible.length)} 张
              </button>
            </div>
          )}
        </div>
      )}
      {bulk && !readOnly && selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-paper-deep/50 px-3 py-2.5">
          <span className="text-small text-ink-soft">已选 {selected.size} 条</span>
          {bulkExtra?.(rows.filter((r) => r.id != null && selected.has(r.id)))}
          <button
            type="button"
            onClick={bulkRemove}
            className="inline-flex h-11 items-center rounded-md px-3 text-small text-danger-ink transition hover:bg-danger-bg-strong"
          >
            批量删除
          </button>
          <button
            type="button"
            onClick={() => setSelected(new Set())}
            className="inline-flex h-11 items-center rounded-md px-3 text-small text-ink-soft transition hover:bg-paper-deep"
          >
            清空选择
          </button>
        </div>
      )}
      {!readOnly && (
        <div className="flex justify-center pt-1">
          <Btn
            onClick={onAddClick ?? add}
            className="h-9 rounded-full border border-dashed border-line bg-transparent px-5 text-small text-ink-soft shadow-none hover:border-brand/45 hover:text-brand"
          >
            + {addLabel}
          </Btn>
        </div>
      )}
    </div>
  )
}

export function RevealBadge({ value }: { value: number | null }) {
  if (value == null) return <Badge tone="muted">未释放</Badge>
  return <Badge tone="brand">第 {value} 卷揭露</Badge>
}

export const settingTableName = settingTableLabel
