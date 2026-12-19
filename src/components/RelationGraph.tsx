import { useMemo, useState } from 'react'
import type { CharacterRow, RelationRow } from '../db/types'
import { layoutGraph, relationCoverage, roleColor } from '../lib/relations'
import { CHARACTER_ROLES } from '../lib/options'

/**
 * 人物谱系图：纯 SVG，零依赖。
 * 不做交互拖拽（这张图是给人「一眼看清结构」的，不是编辑器），
 * 关系本身在下面「关系」里编辑。
 *
 * 悬停一个人 → 他那几条边加粗、其余变淡；这一下就能看出谁是枢纽、谁只有一根线。
 */
export function RelationGraph({
  characters,
  relations,
  width = 760,
  height = 340,
  focus = null,
  onFocus,
}: {
  characters: CharacterRow[]
  relations: RelationRow[]
  width?: number
  height?: number
  /** 页面上点选的人物：和悬停同一种高亮，先悬停后点选都算 */
  focus?: number | null
  /** 点图上的节点 = 点下面的人名按钮；不传则节点只读不可点 */
  onFocus?: (id: number | null) => void
}) {
  const [hover, setHover] = useState<number | null>(null)
  const { nodes, edges, isolated, width: viewWidth } = useMemo(
    () => layoutGraph(characters, relations, { width, height, includeIsolated: true }),
    [characters, relations, width, height],
  )
  const cov = useMemo(() => relationCoverage(characters, relations), [characters, relations])

  const active = hover ?? focus
  const neighbors = useMemo(() => {
    if (active == null) return null
    const set = new Set<number>([active])
    relations.forEach((r) => {
      if (r.fromId === active) set.add(r.toId)
      if (r.toId === active) set.add(r.fromId)
    })
    return set
  }, [active, relations])

  const customRoles = useMemo(() => {
    const custom: string[] = []
    characters.forEach((c) => {
      const role = (c.role ?? '').trim()
      if (role && !(CHARACTER_ROLES as readonly string[]).includes(role) && !custom.includes(role)) custom.push(role)
    })
    return custom
  }, [characters])

  /** 悬停/点选时，连到这个人的线是热的，两端都是邻居的是正常，其余淡掉 */
  const edgeLook = (fromId: number, toId: number) => {
    if (neighbors == null) return { opacity: 1, width: 1.4, hot: false }
    if (fromId === active || toId === active) return { opacity: 1, width: 2.4, hot: true }
    if (neighbors.has(fromId) && neighbors.has(toId)) return { opacity: 0.5, width: 1.4, hot: false }
    return { opacity: 0.12, width: 1.2, hot: false }
  }

  if (!characters.length) {
    return (
      <div className="grid h-[150px] place-items-center rounded-xl border border-dashed border-line/80 px-4 text-center text-small leading-relaxed text-ink-soft">
        还没有人物。先建几个人，再回来画关系。
      </div>
    )
  }

  if (!nodes.length) {
    return (
      <div className="space-y-2">
        <div className="grid h-[136px] place-items-center rounded-xl border border-dashed border-line/80 px-4 text-center text-small leading-relaxed text-ink-soft">
          {characters.length} 个人物，还没有一条关系。
          <br />
          连两条关系，这里就成图了。
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-2.5">
      <div
        tabIndex={0}
        role="group"
        aria-label="人物关系图，可横向滚动"
        className="overflow-x-auto rounded-xl bg-[radial-gradient(circle_at_30%_20%,var(--graph-bg-1)_0%,var(--graph-bg-2)_60%)] ring-1 ring-line/70"
      >
        <svg
          viewBox={`0 0 ${viewWidth} ${height}`}
          className="h-auto w-full min-w-[580px]"
          role="img"
          aria-label="人物关系图"
        >
          <defs>
            <marker id="rg-dot" markerWidth="6" markerHeight="6" refX="3" refY="3">
              <circle cx="3" cy="3" r="2" fill="var(--color-line)" />
            </marker>
          </defs>

          {edges.map((e) => {
            const look = edgeLook(e.from.id, e.to.id)
            const dash = e.type === '对立' || e.type === '竞争' ? '5 4' : undefined
            return (
              <g key={e.id} opacity={look.opacity}>
                <title>
                  {`${e.from.name} — ${e.type} — ${e.to.name}${e.sinceChapter != null ? `（第 ${e.sinceChapter} 章）` : ''}${
                    e.note ? `：${e.note}` : ''
                  }`}
                </title>
                {e.bend === 0 ? (
                  <line
                    x1={e.from.x}
                    y1={e.from.y}
                    x2={e.to.x}
                    y2={e.to.y}
                    stroke={look.hot ? 'var(--color-brand)' : 'var(--color-line)'}
                    strokeWidth={look.width}
                    strokeDasharray={dash}
                  />
                ) : (
                  <path
                    d={`M ${e.from.x} ${e.from.y} Q ${e.cx} ${e.cy} ${e.to.x} ${e.to.y}`}
                    fill="none"
                    stroke={look.hot ? 'var(--color-brand)' : 'var(--color-line)'}
                    strokeWidth={look.width}
                    strokeDasharray={dash}
                  />
                )}
                <text
                  x={e.lx}
                  y={e.ly}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  className="select-none"
                  fontSize={12}
                  fill={look.hot ? 'var(--color-brand)' : 'var(--color-ink-soft)'}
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
            )
          })}

          {nodes.map((n) => {
            const dim = neighbors != null && !neighbors.has(n.id)
            const hot = active === n.id
            const pick = () => onFocus?.(focus === n.id ? null : n.id)
            return (
              <g
                key={n.id}
                opacity={dim ? 0.28 : 1}
                onMouseEnter={() => setHover(n.id)}
                onMouseLeave={() => setHover(null)}
                onClick={onFocus ? pick : undefined}
                onKeyDown={
                  onFocus
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          pick()
                        }
                      }
                    : undefined
                }
                tabIndex={onFocus ? 0 : undefined}
                role={onFocus ? 'button' : undefined}
                aria-label={onFocus ? `只看${n.name}${n.isolated ? '（孤岛人物）' : ''}的关系` : undefined}
                className={onFocus ? 'cursor-pointer focus:outline-none' : undefined}
              >
                <title>{`${n.name} · ${n.role}${n.isolated ? ' · 还没连线' : ''}`}</title>
                <circle cx={n.x} cy={n.y} r={n.r + 3} fill="var(--color-surface)" opacity={0.9} />
                {hot && (
                  <circle cx={n.x} cy={n.y} r={n.r + 6} fill="none" stroke="var(--color-brand)" strokeWidth={1.2} opacity={0.5} />
                )}
                {n.isolated ? (
                  <circle
                    cx={n.x}
                    cy={n.y}
                    r={n.r}
                    fill="var(--color-surface)"
                    stroke="var(--color-warn-line-strong, var(--color-line))"
                    strokeWidth={1.4}
                    strokeDasharray="4 3"
                  />
                ) : (
                  <circle cx={n.x} cy={n.y} r={n.r} fill={roleColor(n.role)} />
                )}
                <text
                  x={n.x}
                  y={n.y}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={n.name.length > 4 ? 7 : n.name.length > 3 ? 7.8 : n.name.length > 2 ? 9.5 : 12}
                  fill={n.isolated ? 'var(--color-ink-soft)' : 'var(--color-surface)'}
                  className="select-none"
                  fontWeight={600}
                >
                  {n.name.length > 4 ? n.name.slice(0, 4) : n.name}
                </text>
                <text
                  x={n.x}
                  y={n.y + n.r + 12}
                  textAnchor="middle"
                  fontSize={12}
                  fill="var(--color-ink-soft)"
                  className="select-none"
                >
                  {n.role}
                </text>
              </g>
            )
          })}
        </svg>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-small text-ink-soft">
        <span className="tabular-nums">
          关系 {edges.length} 条 · 连上 {cov.linked}/{cov.total} 人
        </span>
        <span className="h-3 w-px bg-line" />
        <span>实线 一般关系</span>
        <span>虚线 对立 / 竞争</span>
        {isolated.length > 0 && <span className="text-warn-ink-soft">灰虚线圆 = 还没连线</span>}
        {customRoles.length > 0 && (
          <span
            className="inline-flex items-center gap-1"
            title={`自定义功能位：${customRoles.join('、')}（颜色统一按「其他」画）`}
          >
            <i className="h-1.5 w-1.5 rounded-full" style={{ background: roleColor('') }} />
            其他 {customRoles.length} 种
          </span>
        )}
        {isolated.length > 0 && (
          <span className="text-warn-ink-soft">没连线的：{isolated.map((c) => c.name || '未命名').join('、')}</span>
        )}
      </div>

      <p className="text-small text-ink-soft/85 sm:hidden">图上左右滑，能看到整圈的人</p>
    </div>
  )
}
