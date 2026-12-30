import { useMemo, useState } from 'react'
import type { CharacterRow, RelationRow } from '../db/types'
import {
  buildMatrix,
  cellLabel,
  cellTitle,
  pairKey,
  type MatrixPerson,
  type PairFamily,
} from '../lib/conflictMatrix'

/**
 * 群像冲突矩阵（B11）。
 *
 * 表比图多看一层：图能看出「谁连着」，看不出「谁**从来没连过**」。
 * 群像长书最隐性的缺陷就是那一格空白 —— 八个人的阵营里有一对从头到尾没交集。
 *
 * 不做的事：不自动「补关系」、不判好坏、不按亲疏排序（顺序跟页面一致，人物才不会跳位）。
 */
const FAMILY_CLS: Record<PairFamily, string> = {
  clash: 'bg-warn-bg text-warn-ink-soft',
  bond: 'bg-brand/8 text-brand',
  rank: 'bg-paper text-ink-soft',
  other: 'bg-line/25 text-ink-soft',
}

export function ConflictMatrix({
  characters,
  relations,
  chapterTotal,
  roleColor,
}: {
  characters: CharacterRow[]
  relations: RelationRow[]
  chapterTotal: number
  roleColor: (role: string) => string
}) {
  const [onlyMain, setOnlyMain] = useState(false)
  /**
   * 0.5.3（批次 D · F6）：默认只排「以主角为中心的关系圈」。
   * 18 人全量矩阵在 1440 下比容器宽 32px、960 下宽 512px，一进来就横滚；
   * 8 人的圈子在 960 也装得下，且回答的是同一个问题：他身边谁跟谁不对付。
   */
  const [scope, setScope] = useState<'circle' | 'all'>('circle')
  const all = useMemo(() => buildMatrix(characters, relations, { onlyMain }), [characters, relations, onlyMain])
  const center = useMemo(() => all.people.find((p) => p.main) ?? all.people[0], [all])
  const circleChars = useMemo(() => {
    if (!center) return []
    const ids = new Set<number | undefined>([center.id])
    for (const r of relations) {
      if (r.fromId === center.id) ids.add(r.toId)
      if (r.toId === center.id) ids.add(r.fromId)
    }
    return characters.filter((c) => ids.has(c.id))
  }, [characters, relations, center])
  const circling = scope === 'circle' && circleChars.length >= 2 && circleChars.length < all.people.length
  const m = useMemo(
    () => (circling ? buildMatrix(circleChars, relations, { onlyMain }) : all),
    [circling, circleChars, relations, onlyMain, all],
  )

  if (m.people.length < 2) {
    return (
      <p className="mt-2 rounded-lg border border-dashed border-line px-3 py-6 text-center text-small text-ink-soft">
        至少要有两个人才能排矩阵：现在
        {m.people.length === 1 ? '只有 1 个人' : '一个人都没有'}。
      </p>
    )
  }

  const mainCount = m.people.filter((p) => p.main).length

  return (
    <div data-testid="nf-matrix">
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-small text-ink-soft">
        {circling && (
          <button
            type="button"
            data-testid="nf-matrix-scope"
            onClick={() => setScope('all')}
            className="min-h-7 rounded-md border border-brand/45 bg-brand/8 px-2 py-0.5 text-small text-brand"
            title={`现在只排 ${center?.name || '主角'} 的关系圈；点一下看全部 ${all.people.length} 人（人多时这张表要横滚）`}
          >
            {center?.name || '主角'}的关系圈 {circleChars.length} 人 · 看全量 {all.people.length} 人
          </button>
        )}
        {scope === 'all' && circleChars.length >= 2 && circleChars.length < all.people.length && (
          <button
            type="button"
            data-testid="nf-matrix-scope-back"
            onClick={() => setScope('circle')}
            className="min-h-7 rounded-md border border-line px-2 py-0.5 text-small text-ink-soft hover:text-ink"
          >
            只看 {center?.name || '主角'} 的关系圈
          </button>
        )}
        <span data-testid="nf-matrix-stat">
          <b className="font-medium text-ink">{m.people.length}</b> 人 ·{' '}
          <b className="font-medium text-ink">{m.pairs}</b> 对可能 · 相连{' '}
          <b className="font-medium text-ink">{m.linked}</b> 对（{m.density}%）· 从没交集{' '}
          <b className="font-medium text-ink">{m.pairs - m.linked}</b> 对
        </span>
        {mainCount >= 2 && (
          <button
            type="button"
            aria-pressed={onlyMain}
            data-testid="nf-matrix-main-only"
            onClick={() => setOnlyMain((v) => !v)}
            className={`min-h-7 rounded-md border px-2 py-0.5 text-small transition-colors ${
              onlyMain ? 'border-brand/45 bg-brand/8 text-brand' : 'border-line text-ink-soft hover:text-ink'
            }`}
            title="只留主角 / 对手 / 情感线，6 人以内看得清"
          >
            只含主线 {mainCount} 人
          </button>
        )}
        <span className="flex items-center gap-2 text-micro text-ink-soft/85">
          <span className="inline-flex items-center gap-0.5">
            <i className="inline-block h-2 w-2 rounded-sm bg-warn-bg" />
            冲突
          </span>
          <span className="inline-flex items-center gap-0.5">
            <i className="inline-block h-2 w-2 rounded-sm bg-brand/25" />
            亲近
          </span>
          <span className="inline-flex items-center gap-0.5">
            <i className="inline-block h-2 w-2 rounded-sm bg-line" />
            从属
          </span>
          <span className="inline-flex items-center gap-0.5">
            <i className="inline-block h-2 w-2 rounded-sm border border-line" />
            没连线
          </span>
        </span>
      </div>

      <div className="mt-2 overflow-auto rounded-lg border border-line" style={{ maxHeight: 520 }}>
        <table className="border-collapse text-micro" data-testid="nf-matrix-table">
          <thead>
            <tr>
              <th className="sticky left-0 top-0 z-20 min-w-[92px] border-b border-r border-line bg-surface px-1.5 py-1 text-left font-medium text-ink-soft">
                人物
              </th>
              {m.people.map((p) => (
                <th
                  key={p.id}
                  className="sticky top-0 z-10 border-b border-line bg-surface px-0.5 py-1 text-center font-normal text-ink-soft"
                  title={`${p.name}（${p.role}）`}
                >
                  <span className="mx-auto block w-[3.4rem] truncate">{p.name || '未命名'}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {m.people.map((row) => (
              <tr key={row.id}>
                <th
                  className="sticky left-0 z-10 max-w-[92px] truncate border-b border-r border-line bg-surface px-1.5 py-0.5 text-left font-normal text-ink"
                  title={`${row.name}（${row.role}）`}
                >
                  <i className="mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle" style={{ background: roleColor(row.role) }} />
                  {row.name || '未命名'}
                </th>
                {m.people.map((col) => {
                  if (row.id === col.id) {
                    return (
                      <td key={col.id} className="border-b border-line/60 bg-paper/60 p-0">
                        <div className="grid h-6 w-[3.4rem] place-items-center text-ink-soft/60">·</div>
                      </td>
                    )
                  }
                  const cell = m.cells.get(pairKey(row.id, col.id))
                  const gap = !cell && row.main && col.main
                  return (
                    <td
                      key={col.id}
                      className="border-b border-line/60 p-0"
                      data-testid={`nf-matrix-cell-${row.id}-${col.id}`}
                    >
                      <div
                        title={cellTitle(cell, row.name, col.name)}
                        className={`grid h-6 w-[3.4rem] place-items-center border ${
                          cell
                            ? `border-transparent ${FAMILY_CLS[cell.family]}`
                            : gap
                              ? 'border-dashed border-warn-line-strong/70 text-warn-ink-soft/85'
                              : 'border-transparent text-ink-soft/60'
                        }`}
                      >
                        {cell ? (
                          <span className="max-w-full truncate px-0.5">
                            {cellLabel(cell)}
                          </span>
                        ) : gap ? (
                          <span className="text-micro">空</span>
                        ) : (
                          <span className="text-micro">–</span>
                        )}
                      </div>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {m.gaps.length > 0 && (
        <div className="mt-2 rounded-lg border border-warn-line-strong/50 bg-warn-bg/40 px-2.5 py-2" data-testid="nf-matrix-gaps">
          <p className="text-small text-warn-ink-soft">
            主线之间一次都没同框 <b className="font-medium">{m.gaps.length}</b> 对 —— 群像里最容易变成「跟着出场的道具」的就是这几对：
          </p>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {m.gaps.slice(0, 12).map((g) => (
              <span
                key={`${g.a.id}-${g.b.id}`}
                data-testid="nf-matrix-gap"
                className="rounded border border-warn-line-strong/60 bg-surface px-1.5 py-0.5 text-micro text-ink"
              >
                {g.a.name} × {g.b.name}
              </span>
            ))}
            {m.gaps.length > 12 && <span className="text-micro text-ink-soft">…还有 {m.gaps.length - 12} 对</span>}
          </div>
          <p className="mt-1 text-micro text-ink-soft/85">
            线可以后补：在上面的关系区加一条，或把其中一个人挪出主线（功能位不是永远不变）。
          </p>
        </div>
      )}

      {m.islands.length > 0 && (
        <p className="mt-2 text-small text-ink-soft" data-testid="nf-matrix-islands">
          一条关系都没有：{m.islands.map((p: MatrixPerson) => p.name || '未命名').join('、')}
          {chapterTotal > 0 && <span className="text-ink-soft/85">（图上是灰虚线圆点）</span>}
        </p>
      )}

      {/* P2（0.5.7）：读法两行常驻没人看第二遍，收进 details。空出来的高度给表格本身。
          上面的「没同框」「一条关系都没有」两条是诊断结论，不折。 */}
      <details className="mt-1.5" data-testid="nf-matrix-howto">
        <summary className="cursor-pointer select-none text-micro text-ink-soft/85">怎么读这张表</summary>
        <p className="mt-1 text-micro leading-relaxed text-ink-soft/85">
          颜色分「冲突 / 亲近 / 从属」，格子里写关系类型（多于两种收成「主类型+N」）；虚线黄格 = 主线两人之间一条线都没有。
          一对人多条关系（先盟友后对立）在这张表里是同一格。
        </p>
      </details>
    </div>
  )
}
