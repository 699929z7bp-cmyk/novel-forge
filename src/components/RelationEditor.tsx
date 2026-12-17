import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'
import type { CharacterRow, RelationRow } from '../db/types'
import { RELATION_TYPES } from '../lib/relations'
import { ConfirmButton } from './ConfirmButton'
import { Btn, EmptyHint, Input, Select } from './ui'

/**
 * 关系编辑：一条 = 两个人 + 关系类型 + 建立章 + 备注。
 * 无向边，所以只存一次；同一对人可以有多条（先盟友后对立）。
 */
function Row({ row, characters }: { row: RelationRow; characters: CharacterRow[] }) {
  const patch = (changes: Partial<RelationRow>) =>
    db.relations.update(row.id!, { ...changes, updatedAt: now() } as RelationRow)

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
          value={String(row.fromId)}
          onChange={(e) => patch({ fromId: Number(e.target.value) })}
        >
          {options}
        </Select>
      </div>
      <div className="sm:col-span-2">
        <Select aria-label="关系类型" value={row.type} onChange={(e) => patch({ type: e.target.value })}>
          {RELATION_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
          {!RELATION_TYPES.includes(row.type as (typeof RELATION_TYPES)[number]) && (
            <option value={row.type}>{row.type}</option>
          )}
        </Select>
      </div>
      <div className="sm:col-span-3">
        <Select
          aria-label="关系终点"
          value={String(row.toId)}
          onChange={(e) => patch({ toId: Number(e.target.value) })}
        >
          {options}
        </Select>
      </div>
      <div className="sm:col-span-2">
        <Input
          type="number"
          aria-label="从第几章开始"
          value={row.sinceChapter == null ? '' : String(row.sinceChapter)}
          placeholder="第几章"
          onChange={(e) => patch({ sinceChapter: e.target.value === '' ? null : Number(e.target.value) })}
        />
      </div>
      <div className="sm:col-span-2 sm:justify-self-end">
        <ConfirmButton
          onConfirm={() => db.relations.delete(row.id!)}
          className="text-xs text-ink-soft/85 transition-[color,background-color,border-color,box-shadow,transform,opacity] hover:text-danger-ink"
        >
          删除
        </ConfirmButton>
      </div>
      <div className="col-span-2 sm:col-span-12">
        <Input
          aria-label="关系说明"
          value={row.note}
          placeholder="这条关系的一句话说明（可空）"
          onChange={(e) => patch({ note: e.target.value })}
        />
      </div>
    </div>
  )
}

export function RelationEditor({
  projectId,
  characters,
  focusId = null,
}: {
  projectId: number
  characters: CharacterRow[]
  /** 只显示这个人的关系；null 为全部。由上面的谱系图点选驱动 */
  focusId?: number | null
}) {
  const relations = useLiveQuery(
    () => db.relations.where('projectId').equals(projectId).toArray(),
    [projectId],
  )

  if (!relations) return <div className="h-20 animate-pulse rounded-xl bg-paper-deep" />

  const shown = focusId == null ? relations : relations.filter((r) => r.fromId === focusId || r.toId === focusId)

  const add = async () => {
    // 正在只看某个人时，新边默认从他出发，省一次下拉
    const a = focusId ?? characters[0]?.id
    const b = characters.find((c) => c.id !== a)?.id
    if (a == null || b == null) return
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
  }

  const broken = relations.filter(
    (r) => !characters.some((c) => c.id === r.fromId) || !characters.some((c) => c.id === r.toId),
  )

  const purgeBroken = async () => {
    await db.relations.bulkDelete(broken.map((r) => r.id!))
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-xs leading-relaxed text-ink-soft">
          关系是无向的，存一次就行；「第几章」记这条关系在哪一章建立或揭开，画图时会标在连线上。
        </p>
        <Btn onClick={add} disabled={characters.length < 2} className="px-2.5 py-1 text-xs">
          + 连一条关系
        </Btn>
      </div>

      {characters.length < 2 ? (
        <EmptyHint>至少要有两个人物才能连关系。先在上面加人。</EmptyHint>
      ) : shown.length === 0 ? (
        <EmptyHint>
          {focusId == null
            ? '还没有关系。主角和对手之间连一条「对立」，谱系图就有骨架了。'
            : '这个人还没有关系。用上面的「+ 连一条关系」把他接进网里。'}
        </EmptyHint>
      ) : (
        shown.map((r) => <Row key={r.id} row={r} characters={characters} />)
      )}

      {broken.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-warn-line bg-warn-bg px-3 py-2 text-xs text-warn-ink-soft">
          <span>有 {broken.length} 条关系指向已删除的人物，画图时会自动跳过。</span>
          <ConfirmButton
            title="清理失效关系"
            onConfirm={() => void purgeBroken()}
            className="ml-auto rounded-md border border-warn-line-strong bg-surface px-2 py-0.5 text-xs text-warn-ink-soft hover:bg-warn-bg-strong"
          >
            清理失效关系
          </ConfirmButton>
        </div>
      )}
    </div>
  )
}
