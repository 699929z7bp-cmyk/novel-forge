import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { db, now } from '../db/db'
import type { MaterialKind, MaterialRow } from '../db/types'
import { RequireProject } from '../components/RequireProject'
import { Badge, Btn, EmptyHint, Input, PageHeader, Section, Textarea } from '../components/ui'
import { TagInput } from '../components/TagInput'
import { ConfirmButton } from '../components/ConfirmButton'
import { useApp } from '../store/app'

const KINDS: MaterialKind[] = ['桥段', '灵感', '资料']

/** 一条素材：攒下来就能用的东西。编辑即存，不另设保存按钮 */
function MaterialCard({ row, onDeleted }: { row: MaterialRow; onDeleted: () => void }) {
  const [draft, setDraft] = useState(row)
  const pending = useRef<Record<string, unknown>>({})
  const timer = useRef<number | undefined>(undefined)
  const dirty = useRef(false)

  useEffect(() => {
    if (!dirty.current) setDraft(row)
  }, [row])
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const patch = (key: string, val: unknown) => {
    setDraft((d) => ({ ...d, [key]: val }) as MaterialRow)
    pending.current = { ...pending.current, [key]: val }
    dirty.current = true
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(async () => {
      await db.materials.update(row.id!, { ...pending.current, updatedAt: now() })
      pending.current = {}
      dirty.current = false
    }, 350)
  }

  return (
    <div className="rounded-xl border border-line bg-surface">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <Badge tone="brand">{draft.kind}</Badge>
          <span className="truncate text-sm font-semibold text-ink">
            {draft.title || <span className="font-normal text-ink-soft/85">未命名素材</span>}
          </span>
        </div>
        <ConfirmButton
          onConfirm={async () => {
            await db.materials.delete(row.id!)
            onDeleted()
          }}
          title="删除这条素材"
          className="inline-flex h-6 shrink-0 items-center rounded-md px-1.5 text-[11px] text-ink-soft/85 transition-colors hover:bg-red-50 hover:text-red-600"
          confirmClassName="inline-flex h-6 shrink-0 items-center rounded-md px-1.5 text-[11px] font-medium text-red-700 hover:bg-red-100"
        >
          删除
        </ConfirmButton>
      </div>
      <div className="grid gap-3 p-4 sm:grid-cols-2">
        <label className="sm:col-span-2">
          <span className="mb-1 block text-[11px] font-medium text-ink-soft">标题</span>
          <Input value={draft.title} placeholder="一句话说清这条是什么" onChange={(e) => patch('title', e.target.value)} />
        </label>
        <label className="sm:col-span-2">
          <span className="mb-1 block text-[11px] font-medium text-ink-soft">内容 / 用法</span>
          <Textarea grow rows={2} value={draft.content} placeholder="细节、怎么用、用在哪段冲突里" onChange={(e) => patch('content', e.target.value)} />
        </label>
        <label>
          <span className="mb-1 block text-[11px] font-medium text-ink-soft">类型</span>
          <Input value={draft.kind} onChange={(e) => patch('kind', e.target.value)} list="material-kinds" />
          <datalist id="material-kinds">
            {KINDS.map((k) => (
              <option key={k} value={k} />
            ))}
          </datalist>
        </label>
        <label>
          <span className="mb-1 block text-[11px] font-medium text-ink-soft">引用章（可空）</span>
          <Input
            type="number"
            value={draft.chapterRef == null ? '' : String(draft.chapterRef)}
            placeholder="第 12 章"
            onChange={(e) => patch('chapterRef', e.target.value === '' ? null : Number(e.target.value))}
          />
        </label>
        <label className="sm:col-span-2">
          <span className="mb-1 block text-[11px] font-medium text-ink-soft">标签</span>
          <TagInput value={draft.tags} onChange={(v) => patch('tags', v)} />
        </label>
        {draft.chapterRef != null && (
          <Link
            to={`/manuscript?index=${draft.chapterRef}`}
            className="text-[10.5px] font-medium text-brand underline sm:col-span-2"
          >
            跳到第 {draft.chapterRef} 章
          </Link>
        )}
      </div>
    </div>
  )
}

function MaterialsInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  const [kind, setKind] = useState<MaterialKind | 'all'>('all')
  const [q, setQ] = useState('')

  const rows = useLiveQuery(
    () => db.materials.where('projectId').equals(projectId).toArray(),
    [projectId],
  )

  const add = async () => {
    const t = now()
    await db.materials.add({
      projectId,
      kind: '灵感',
      title: '',
      content: '',
      tags: [],
      chapterRef: null,
      order: (rows?.length ?? 0) + 1,
      createdAt: t,
      updatedAt: t,
    } as MaterialRow)
  }

  if (!rows) return <div className="h-40 animate-pulse rounded-xl bg-paper-deep" />

  const kw = q.trim().toLowerCase()
  const shown = rows
    .filter((r) => (kind === 'all' ? true : r.kind === kind))
    .filter(
      (r) =>
        !kw ||
        `${r.title} ${r.content} ${r.tags.join(' ')}`.toLowerCase().includes(kw),
    )
    .sort((a, b) => a.order - b.order)

  const count = (k: MaterialKind) => rows.filter((r) => r.kind === k).length

  return (
    <div className="space-y-4">
      <PageHeader
        step="🏷"
        title="素材库"
        desc="攒下来的桥段、灵感、参考资料。先记下来再说，写卡壳时翻得到就够了；标签和引用章方便以后回查。"
        actions={
          <Btn variant="primary" onClick={add}>
            + 记一条素材
          </Btn>
        }
      />

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setKind('all')}
          className={`rounded-lg border px-2.5 py-1 text-[11px] transition-colors ${
            kind === 'all' ? 'border-brand/35 bg-brand/10 font-medium text-brand' : 'border-line text-ink-soft hover:bg-surface hover:text-ink'
          }`}
        >
          全部 {rows.length}
        </button>
        {KINDS.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setKind(k)}
            className={`rounded-lg border px-2.5 py-1 text-[11px] transition-colors ${
              kind === k ? 'border-brand/35 bg-brand/10 font-medium text-brand' : 'border-line text-ink-soft hover:bg-surface hover:text-ink'
            }`}
          >
            {k} {count(k)}
          </button>
        ))}
        {rows.length > 6 && (
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜标题 / 内容 / 标签"
            className="w-full max-w-[220px] py-1 text-[11px]"
          />
        )}
      </div>

      <Section title="素材列表" desc="条目即改即存；引用章可以直接跳过去看正文。">
        {shown.length === 0 ? (
          <EmptyHint>
            {rows.length === 0
              ? '还没有素材。读到好桥段、想到一个点子，先往这里丢一条，标签之后再补。'
              : '这一栏是空的。'}
          </EmptyHint>
        ) : (
          <div className="space-y-3">
            {shown.map((m) => (
              <MaterialCard key={m.id} row={m} onDeleted={() => undefined} />
            ))}
          </div>
        )}
      </Section>
    </div>
  )
}

export function MaterialsPage() {
  return (
    <RequireProject>
      <MaterialsInner />
    </RequireProject>
  )
}