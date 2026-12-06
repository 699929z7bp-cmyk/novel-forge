import { useMemo } from 'react'
import type { CharacterRow, RelationRow } from '../db/types'
import { layoutGraph, relationCoverage, roleColor } from '../lib/relations'

/**
 * 人物谱系图：纯 SVG，零依赖。
 * 不做交互拖拽（这张图是给人「一眼看清结构」的，不是编辑器），
 * 关系本身在 ④ 设定 → 人物 里编辑。
 */
export function RelationGraph({
  characters,
  relations,
  width = 560,
  height = 320,
}: {
  characters: CharacterRow[]
  relations: RelationRow[]
  width?: number
  height?: number
}) {
  const { nodes, edges, isolated, width: viewWidth } = useMemo(
    () => layoutGraph(characters, relations, { width, height }),
    [characters, relations, width, height],
  )
  const cov = useMemo(() => relationCoverage(characters, relations), [characters, relations])

  if (!characters.length) {
    return (
      <div className="grid h-[150px] place-items-center rounded-xl border border-dashed border-line/80 px-4 text-center text-xs leading-relaxed text-ink-soft">
        还没有人物。先建几个人，再回来画关系。
      </div>
    )
  }

  if (!nodes.length) {
    return (
      <div className="space-y-2">
        <div className="grid h-[136px] place-items-center rounded-xl border border-dashed border-line/80 px-4 text-center text-xs leading-relaxed text-ink-soft">
          {characters.length} 个人物，还没有一条关系。
          <br />
          连两条关系，这里就成图了。
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-xl bg-[radial-gradient(circle_at_30%_20%,var(--graph-bg-1)_0%,var(--graph-bg-2)_60%)] ring-1 ring-line/70">
        <svg viewBox={`0 0 ${viewWidth} ${height}`} className="h-auto w-full" role="img" aria-label="人物关系图">
          <defs>
            <marker id="rg-dot" markerWidth="6" markerHeight="6" refX="3" refY="3">
              <circle cx="3" cy="3" r="2" fill="var(--color-line)" />
            </marker>
          </defs>

          {edges.map((e) => (
            <g key={e.id}>
              {e.bend === 0 ? (
                <line
                  x1={e.from.x}
                  y1={e.from.y}
                  x2={e.to.x}
                  y2={e.to.y}
                  stroke="var(--color-line)"
                  strokeWidth={1.4}
                  strokeDasharray={e.type === '对立' || e.type === '竞争' ? '5 4' : undefined}
                />
              ) : (
                <path
                  d={`M ${e.from.x} ${e.from.y} Q ${e.cx} ${e.cy} ${e.to.x} ${e.to.y}`}
                  fill="none"
                  stroke="var(--color-line)"
                  strokeWidth={1.4}
                  strokeDasharray={e.type === '对立' || e.type === '竞争' ? '5 4' : undefined}
                />
              )}
              <text
                x={e.lx}
                y={e.ly}
                textAnchor="middle"
                dominantBaseline="middle"
                className="select-none"
                fontSize={9.5}
                fill="var(--color-ink-soft)"
                stroke="var(--color-surface)"
                strokeWidth={3}
                strokeLinejoin="round"
                paintOrder="stroke"
              >
                {e.type}
                {e.sinceChapter != null && (
                  <tspan fill="var(--color-ink-soft)"> · 第{e.sinceChapter}章</tspan>
                )}
              </text>
            </g>
          ))}

          {nodes.map((n) => (
            <g key={n.id}>
              <circle cx={n.x} cy={n.y} r={n.r + 3} fill="var(--color-surface)" opacity={0.9} />
              <circle cx={n.x} cy={n.y} r={n.r} fill={roleColor(n.role)} />
              <text
                x={n.x}
                y={n.y}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={n.name.length > 2 ? 9 : 12}
                fill="var(--color-surface)"
                className="select-none"
                fontWeight={600}
              >
                {n.name.length > 3 ? n.name.slice(0, 3) : n.name}
              </text>
              <text
                x={n.x}
                y={n.y + n.r + 12}
                textAnchor="middle"
                fontSize={9}
                fill="var(--color-ink-soft)"
                className="select-none"
              >
                {n.role}
              </text>
            </g>
          ))}
        </svg>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[10px] text-ink-soft">
        <span>
          关系 {edges.length} 条 · 连上 {cov.linked}/{cov.total} 人
        </span>
        {isolated.length > 0 && (
          <span className="text-amber-700">
            没连线的：{isolated.map((c) => c.name || '未命名').join('、')}
          </span>
        )}
      </div>
    </div>
  )
}
