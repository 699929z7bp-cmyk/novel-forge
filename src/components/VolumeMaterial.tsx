/**
 * 卷卡底部的「取素材」：写分卷大纲时，四件事（目标 / 冲突 / 高潮 / 钩子）最缺成形的东西 ——
 * 「这一卷打什么」「高潮摆在哪」这类，库里恰好有一批三幕、起承转合、30 个节拍的结构模板。
 *
 * 插入落到「选好的那个字段末尾」：卷纲是分条写的，追加一段比插到中间更常用；
 * 而且这里没有 textarea 光标可读（卷卡字段是 EntityList 内部渲染的），末尾是唯一稳的落点。
 *
 * 走 EntityList 的 rowAside 通道 —— patch 之后和手打一样进草稿、350ms 落盘、可被 liveQuery 回读。
 */
import { useState } from 'react'
import { insertAtEnd } from '../lib/insertMaterial'
import { MaterialPicker, type MatInsertInfo } from './MaterialPicker'

const FIELDS = [
  { key: 'goal', label: '卷目标' },
  { key: 'conflict', label: '卷内冲突' },
  { key: 'climax', label: '卷末高潮' },
  { key: 'hook', label: '卷末钩子' },
] as const

type FieldKey = (typeof FIELDS)[number]['key']

export function VolumeMaterial({
  projectId,
  row,
  patch,
}: {
  projectId: number
  /** 这一卷的当前草稿（EntityList 的 draft，不是库里的旧行） */
  row: Record<string, unknown>
  patch: (key: string, value: unknown) => void
}) {
  const [open, setOpen] = useState(false)
  const [field, setField] = useState<FieldKey>('goal')
  const label = FIELDS.find((f) => f.key === field)?.label ?? '卷目标'

  const onInsert = (block: string, _info: MatInsertInfo) => {
    const cur = String(row[field] ?? '')
    patch(field, insertAtEnd(cur, block).text)
  }

  return (
    <div className="border-t border-line px-4 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 text-small font-medium text-ink">
          取素材
          <span className="ml-1.5 text-micro font-normal text-ink-soft/85">插到「{label}」末尾</span>
        </span>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          data-testid="vol-mat-toggle"
          className="min-h-7 shrink-0 rounded-lg border border-line px-2 py-0.5 text-micro text-ink-soft hover:bg-paper-deep"
        >
          {open ? '收起' : '展开素材库'}
        </button>
      </div>

      {open && (
        <>
          <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="插到哪个字段">
            {FIELDS.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setField(f.key)}
                aria-pressed={field === f.key}
                data-testid={`vol-mat-field-${f.key}`}
                className={`min-h-7 rounded-md border px-2 py-0.5 text-micro transition-colors ${
                  field === f.key
                    ? 'border-brand/45 bg-brand/8 text-brand'
                    : 'border-line text-ink-soft hover:border-ink-soft/60'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="mt-2">
            <MaterialPicker projectId={projectId} onInsert={onInsert} testid="volmat" />
          </div>
        </>
      )}
    </div>
  )
}
