import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'
import type { CharacterRow, RelationRow } from '../db/types'
import { RELATION_TYPES } from '../lib/relations'
import type { RelationIssue } from '../lib/pedigree'
import { noteError } from '../lib/errorLog'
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

/**
 * 关系编辑：一条 = 两个人 + 关系类型 + 建立章 + 备注。
 * 无向边，所以只存一次；同一对人可以有多条（先盟友后对立）。
 *
 * 保存链路与 EntityList 同构：350ms 防抖、失败回队、卸载 flush、只读双保险。
 * 关系说明输入框逐键写库既费同步又吞异常，这里不再裸调 `db.relations.update`。
 */
function Row({
  row,
  characters,
  readOnly,
}: {
  row: RelationRow
  characters: CharacterRow[]
  readOnly: boolean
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

  const del = async () => {
    if (readOnly || row.id == null) return
    clearSaveState('relations', row.id)
    await db.relations.delete(row.id)
  }

  const options = characters.map((c) => (
    <option key={c.id} value={c.id}>
      {c.name || '未命名'}
    </option>
  ))

  return (
    <div className="grid grid-cols-2 items-center gap-2 rounded-xl border border-line/80 bg-surface px-3 py-2 sm:grid-cols-12">
      <div className="sm:col-span-3">
        <Select
          aria-label="关系起点"
          value={String(draft.fromId)}
          disabled={readOnly}
          onChange={(e) => patch('fromId', Number(e.target.value))}
        >
          {options}
        </Select>
      </div>
      <div className="sm:col-span-2">
        <Select
          aria-label="关系类型"
          value={draft.type}
          disabled={readOnly}
          onChange={(e) => patch('type', e.target.value)}
        >
          {RELATION_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
          {!RELATION_TYPES.includes(draft.type as (typeof RELATION_TYPES)[number]) && (
            <option value={draft.type}>{draft.type}</option>
          )}
        </Select>
      </div>
      <div className="sm:col-span-3">
        <Select
          aria-label="关系终点"
          value={String(draft.toId)}
          disabled={readOnly}
          onChange={(e) => patch('toId', Number(e.target.value))}
        >
          {options}
        </Select>
      </div>
      <div className="sm:col-span-2">
        <Input
          type="number"
          min={1}
          aria-label="从第几章开始"
          value={draft.sinceChapter == null ? '' : String(draft.sinceChapter)}
          placeholder="第几章"
          disabled={readOnly}
          onChange={(e) => {
            const n = Number(e.target.value)
            patch('sinceChapter', e.target.value === '' || !Number.isFinite(n) || n < 1 ? null : Math.floor(n))
          }}
        />
      </div>
      <div className="sm:col-span-2 sm:justify-self-end">
        {readOnly ? (
          <span className="text-xs text-ink-soft/85">{label.text}</span>
        ) : (
          <ConfirmButton
            onConfirm={del}
            className="text-xs text-ink-soft/85 transition-[color,background-color,border-color,box-shadow,transform,opacity] hover:text-danger-ink"
          >
            删除
          </ConfirmButton>
        )}
      </div>
      <div className="col-span-2 sm:col-span-12">
        <Input
          aria-label="关系说明"
          value={draft.note}
          placeholder="这条关系的一句话说明（可空）"
          disabled={readOnly}
          onChange={(e) => patch('note', e.target.value)}
        />
      </div>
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
}: {
  projectId: number
  characters: CharacterRow[]
  /** 只显示这个人的关系；null 为全部。由上面的谱系图点选驱动 */
  focusId?: number | null
  readOnly?: boolean
  /** 体检出的关系硬伤：自连 / 悬空 / 重复，逐条给修复入口 */
  issues?: RelationIssue[]
  onFixed?: () => void
}) {
  const relations = useLiveQuery(
    () => db.relations.where('projectId').equals(projectId).toArray(),
    [projectId],
  )

  if (!relations) return <div className="h-20 animate-pulse rounded-xl bg-paper-deep" />

  const shown = focusId == null ? relations : relations.filter((r) => r.fromId === focusId || r.toId === focusId)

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

  const broken = relations.filter(
    (r) => !characters.some((c) => c.id === r.fromId) || !characters.some((c) => c.id === r.toId),
  )

  const purgeBroken = async () => {
    if (readOnly) return
    try {
      await db.relations.bulkDelete(broken.map((r) => r.id!))
      onFixed?.()
      toast(`已清理 ${broken.length} 条失效关系`, 'ok')
    } catch (err) {
      noteError(err, 'relation-purge')
      toast('没清理干净，再试一次', 'error')
    }
  }

  const fixIssue = async (issue: RelationIssue) => {
    if (readOnly || issue.id == null) return
    try {
      await db.relations.delete(issue.id)
      onFixed?.()
      toast('已删掉这条有问题的关系', 'ok')
    } catch (err) {
      noteError(err, 'relation-fix')
      toast('没删掉，再试一次', 'error')
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-xs leading-relaxed text-ink-soft">
          关系是无向的，存一次就行；「第几章」记这条关系在哪一章建立或揭开，画图时会标在连线上。
        </p>
        <Btn onClick={add} disabled={readOnly || characters.length < 2} className="px-2.5 py-1 text-xs">
          + 连一条关系
        </Btn>
      </div>

      {issues.length > 0 && (
        <div className="space-y-1.5 rounded-lg border border-warn-line bg-warn-bg px-3 py-2 text-xs text-warn-ink-soft">
          <span className="font-medium">关系里有 {issues.length} 处硬伤，点一条删一条：</span>
          {issues.slice(0, 6).map((issue, i) => (
            <div key={`${issue.id}-${i}`} className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1">{issue.text}</span>
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => void fixIssue(issue)}
                  className="rounded border border-warn-line-strong bg-surface px-1.5 py-0.5 hover:bg-warn-bg-strong"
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
      ) : shown.length === 0 ? (
        <EmptyHint>
          {focusId == null
            ? '还没有关系。主角和对手之间连一条「对立」，谱系图就有骨架了。'
            : '这个人还没有关系。用上面的「+ 连一条关系」把他接进网里。'}
        </EmptyHint>
      ) : (
        shown.map((r) => <Row key={r.id} row={r} characters={characters} readOnly={readOnly} />)
      )}

      {broken.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-warn-line bg-warn-bg px-3 py-2 text-xs text-warn-ink-soft">
          <span>有 {broken.length} 条关系指向已删除的人物，画图时会自动跳过；人物从回收站恢复后这些边会自己回来。</span>
          {!readOnly && (
            <ConfirmButton
              title="清理失效关系"
              onConfirm={() => void purgeBroken()}
              className="ml-auto rounded-md border border-warn-line-strong bg-surface px-2 py-0.5 text-xs text-warn-ink-soft hover:bg-warn-bg-strong"
            >
              清理失效关系
            </ConfirmButton>
          )}
        </div>
      )}
    </div>
  )
}
