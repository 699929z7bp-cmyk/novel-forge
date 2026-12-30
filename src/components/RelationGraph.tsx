import { useEffect, useMemo, useRef, useState } from 'react'
import type { CharacterRow, RelationRow } from '../db/types'
import { layoutGraph, relationCoverage, roleColor } from '../lib/relations'
import { nodeLabel } from '../lib/graphLabel'
import { pickEdgeLabelsTiered } from '../lib/graphLabels'
import { CHARACTER_ROLES } from '../lib/options'

/** 缩放档位：放大看密集关系，缩小看全貌 */
const ZOOM_STEPS = [0.8, 1, 1.3, 1.6, 2] as const

/**
 * 箭头终点从圆心退到圆边外 7px。
 * 不退的话箭头有一半压在圆点底下，看起来像线没画到头。
 * 用弦方向近似切线：弯出去的边偏几度，肉眼看不出来。
 */
function trimToNode(e: { from: { x: number; y: number }; to: { x: number; y: number; r?: number } }) {
  const dx = e.to.x - e.from.x
  const dy = e.to.y - e.from.y
  const len = Math.hypot(dx, dy) || 1
  // 留 12px：箭头长 11，若只让 7px，箭头整根会躲进圆里，图上就看不见方向
  const gap = (e.to.r ?? 16) + 12
  return { x: e.to.x - (dx / len) * gap, y: e.to.y - (dy / len) * gap }
}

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
  relationTypes,
  isolatedOnly = false,
}: {
  characters: CharacterRow[]
  relations: RelationRow[]
  width?: number
  height?: number
  /** 页面上点选的人物：和悬停同一种高亮，先悬停后点选都算 */
  focus?: number | null
  /** 点图上的节点 = 点下面的人名按钮；不传则节点只读不可点 */
  onFocus?: (id: number | null) => void
  /** 第35项：只看指定关系类型（undefined = 全部） */
  relationTypes?: string[] | null
  /** 第35项：只看孤立节点 */
  isolatedOnly?: boolean
}) {
  const [hover, setHover] = useState<number | null>(null)
  /** 第34项：缩放 + 拖拽平移。纯视图变换，不改布局坐标，圆形布局仍然固定 */
  const [zoomIdx, setZoomIdx] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const dragRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null)
  const zoom = ZOOM_STEPS[zoomIdx]

  /** 第34项：画布宽度跟随容器。传入的 width 只作首屏种子，挂载后量真实宽度 */
  const wrapRef = useRef<HTMLDivElement>(null)
  const [autoWidth, setAutoWidth] = useState(width)
  useEffect(() => {
    const el = wrapRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver((entries) => {
      const w = Math.round(entries[0]?.contentRect.width ?? 0)
      if (w > 0) setAutoWidth(Math.max(580, w))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // 第35项：按关系类型 / 只看孤立筛出参与绘制的边与人
  const shownRelations = useMemo(
    () => (relationTypes ? relations.filter((r) => relationTypes.includes(r.type)) : relations),
    [relations, relationTypes],
  )
  // 高度跟随人数：人越多圆布局越需要纵向空间，避免节点和角色名挤在一起
  // 高度跟视口走：以前最长 560，12 个人就占掉大半视口，把弧线与档案顶到第 3、4 屏。
  // 现在按窗口高取 46%（300–520），人多只在区间里加，不再无限拉长。
  const vhCap = Math.max(300, Math.min(520, Math.round((typeof window === 'undefined' ? 840 : window.innerHeight) * 0.46)))
  const autoHeight = Math.max(height, Math.min(vhCap, 240 + characters.length * 12))
  const { nodes, edges, isolated, width: viewWidth } = useMemo(
    () => layoutGraph(characters, shownRelations, { width: autoWidth, height: autoHeight, includeIsolated: true }),
    [characters, shownRelations, autoWidth, autoHeight],
  )
  // 只看孤立节点：过滤掉有连线的普通节点
  const shownNodes = useMemo(
    () => (isolatedOnly ? nodes.filter((n) => n.isolated) : nodes),
    [nodes, isolatedOnly],
  )
  const shownEdges = useMemo(() => {
    if (!isolatedOnly) return edges
    const ids = new Set(shownNodes.map((n) => n.id))
    return edges.filter((e) => ids.has(e.from.id) && ids.has(e.to.id))
  }, [edges, isolatedOnly, shownNodes])
  const cov = useMemo(() => relationCoverage(characters, relations), [characters, relations])

  /** 圆里的名字（按半径算一次就够，半径相同的节点共用） */
  const labelCache = useMemo(() => new Map<string, ReturnType<typeof nodeLabel>>(), [])
  const labelOf = (name: string, r: number) => {
    const key = `${r}|${name}`
    const hit = labelCache.get(key)
    if (hit) return hit
    const made = nodeLabel(name, r)
    labelCache.set(key, made)
    return made
  }

  /**
   * 圆下那行功能位：人少时是信息，人多时是障碍。
   * 30 人 / r=27 时相邻两行 12px 字会压住邻座的圆点，e2e 里连悬停都点不进去
   * （实测报「终极对手 这段文字 intercepts pointer events」）。所以只在小图常驻，
   * 大图改成悬停时给当前这个人看 —— 颜色 + 图例仍然一直在。
   */
  const showRoleText = shownNodes.length <= 14

  const active = hover ?? focus
  const neighbors = useMemo(() => {
    if (active == null) return null
    const set = new Set<number>([active])
    shownRelations.forEach((r) => {
      if (r.fromId === active) set.add(r.toId)
      if (r.toId === active) set.add(r.fromId)
    })
    return set
  }, [active, shownRelations])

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

  // 视图变换：缩放改 viewBox 尺寸，拖拽改 viewBox 原点；画布尺寸固定，布局坐标不变
  const vbW = viewWidth / zoom
  const vbH = autoHeight / zoom
  const vbX = (viewWidth - vbW) / 2 + pan.x
  const vbY = (autoHeight - vbH) / 2 + pan.y
  /** 边标签避让：撞到节点或别的标签就不画字（线和 title 仍在，悬停能看全） */
  const edgeLabelIds = useMemo(() => {
    /* P2（0.5.7）：原来对「热」的边无条件 kept.add，直接绕过避让 —— 一点人，他名下 8 条线的
       「盟友 · 第3章」全被硬塞进图里，中部文字糊成一团就是这么来的。
       现在：聚焦时只给这个人的线排标签（其余线已经淡到 0.12，字本来也读不清），
       并且一样过避让；撞了就不画字，线 / 箭头 / title 都在，悬停照样看全。 */
    const pool = neighbors == null ? shownEdges : shownEdges.filter((e) => edgeLook(e.from.id, e.to.id).hot)
    const labels = pool.map((e) => ({
      id: e.id,
      short: e.type,
      text: `${e.type}${e.sinceChapter != null ? ` · 第${e.sinceChapter}章` : ''}`,
      x: e.lx,
      y: e.ly,
    }))
    const nodes = shownNodes.map((n) => ({ x: n.x, y: n.y, r: n.r, name: n.name }))
    return pickEdgeLabelsTiered(labels, nodes)
  }, [shownEdges, shownNodes, neighbors, active])

  const canZoomIn = zoomIdx < ZOOM_STEPS.length - 1
  const canZoomOut = zoomIdx > 0

  const resetView = () => {
    setZoomIdx(1)
    setPan({ x: 0, y: 0 })
  }

  return (
    <div className="space-y-2.5">
      {/* 第34项：缩放 / 拖拽 / 重置。桌面有明确按钮，鼠标拖动画布平移 */}
      <div className="flex flex-wrap items-center gap-1.5 text-small text-ink-soft">
        <span className="mr-auto text-small text-ink-soft/85">
          {isolatedOnly ? `只看孤立 ${shownNodes.length} 人` : `关系 ${shownEdges.length} 条 · 连上 ${cov.linked}/${cov.total} 人`}
          <span className="ml-1.5 opacity-70">· 拖动画布可平移</span>
        </span>
        <button
          type="button"
          onClick={() => setZoomIdx((i) => Math.max(0, i - 1))}
          disabled={!canZoomOut}
          aria-label="缩小关系图"
          title="缩小"
          className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-line transition-colors hover:border-brand/45 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
        >
          −
        </button>
        <span className="w-9 shrink-0 text-center tabular-nums text-ink-soft/85">{Math.round(zoom * 100)}%</span>
        <button
          type="button"
          onClick={() => setZoomIdx((i) => Math.min(ZOOM_STEPS.length - 1, i + 1))}
          disabled={!canZoomIn}
          aria-label="放大关系图"
          title="放大"
          className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-line transition-colors hover:border-brand/45 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
        >
          +
        </button>
        <button
          type="button"
          onClick={resetView}
          aria-label="重置关系图视图"
          title="重置视图"
          className="min-h-7 rounded-md border border-line px-2 py-0.5 transition-colors hover:border-brand/45 hover:text-ink"
        >
          重置
        </button>
      </div>

      <div
        ref={wrapRef}
        tabIndex={0}
        role="group"
        aria-label="人物关系图，可拖拽平移、按钮缩放"
        className="rounded-xl bg-[radial-gradient(circle_at_30%_20%,var(--graph-bg-1)_0%,var(--graph-bg-2)_60%)] ring-1 ring-line/70"
        onPointerDown={(e) => {
          // 只在处理「拖拽画布」时记录起点；节点上的点选由节点自己处理
          dragRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y }
          ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
        }}
        onPointerMove={(e) => {
          const d = dragRef.current
          if (!d) return
          // 屏幕像素换算到 viewBox 单位
          const rect = e.currentTarget.getBoundingClientRect()
          const scaleX = vbW / Math.max(1, rect.width)
          const scaleY = vbH / Math.max(1, rect.height)
          setPan({ x: d.px - (e.clientX - d.x) * scaleX, y: d.py - (e.clientY - d.y) * scaleY })
        }}
        onPointerUp={(e) => {
          dragRef.current = null
          ;(e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId)
        }}
        onPointerCancel={() => {
          dragRef.current = null
        }}
      >
        <svg
          viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
          className="h-auto w-full select-none"
          role="img"
          aria-label="人物关系图"
          data-testid="nf-rel-graph"
        >
          <defs>
            <marker id="rg-dot" markerWidth="6" markerHeight="6" refX="3" refY="3">
              <circle cx="3" cy="3" r="2" fill="var(--color-line)" />
            </marker>
            {/* 只有有向关系（师徒 / 上下级 / 暗恋）才画箭头：对称的线画箭头等于谎称有方向 */}
            <marker
              id="rg-arrow"
              markerWidth="11"
              markerHeight="11"
              refX="10"
              refY="5.5"
              orient="auto"
              markerUnits="userSpaceOnUse"
            >
              <path d="M 0 0 L 11 5.5 L 0 11 z" fill="var(--color-ink-soft)" />
            </marker>
            <marker
              id="rg-arrow-hot"
              markerWidth="11"
              markerHeight="11"
              refX="10"
              refY="5.5"
              orient="auto"
              markerUnits="userSpaceOnUse"
            >
              <path d="M 0 0 L 11 5.5 L 0 11 z" fill="var(--color-brand)" />
            </marker>
          </defs>

          {shownEdges.map((e) => {
            const look = edgeLook(e.from.id, e.to.id)
            const dash = e.type === '对立' || e.type === '竞争' ? '5 4' : undefined
            // 有向的才带箭头；箭头停在圆边外 7px，否则被圆点盖掉一半
            const arrow = e.directed ? (look.hot ? 'url(#rg-arrow-hot)' : 'url(#rg-arrow)') : undefined
            const tip = e.directed ? trimToNode(e) : { x: e.to.x, y: e.to.y }
            return (
              <g key={e.id} opacity={look.opacity} data-dir={e.directed ? '1' : '0'}>
                <title>
                  {`${e.from.name} — ${e.type} — ${e.to.name}${e.sinceChapter != null ? `（第 ${e.sinceChapter} 章）` : ''}${
                    e.note ? `：${e.note}` : ''
                  }`}
                </title>
                {e.bend === 0 ? (
                  <line
                    x1={e.from.x}
                    y1={e.from.y}
                    x2={tip.x}
                    y2={tip.y}
                    stroke={look.hot ? 'var(--color-brand)' : 'var(--color-line)'}
                    strokeWidth={look.width}
                    strokeDasharray={dash}
                    markerEnd={arrow}
                  />
                ) : (
                  <path
                    d={`M ${e.from.x} ${e.from.y} Q ${e.cx} ${e.cy} ${tip.x} ${tip.y}`}
                    fill="none"
                    stroke={look.hot ? 'var(--color-brand)' : 'var(--color-line)'}
                    strokeWidth={look.width}
                    strokeDasharray={dash}
                    markerEnd={arrow}
                  />
                )}
                {edgeLabelIds.has(e.id) && (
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
                  {edgeLabelIds.get(e.id) === 'full' && e.sinceChapter != null && (
                    <tspan fill="var(--color-ink-soft)"> · 第{e.sinceChapter}章</tspan>
                  )}
                </text>
                )}
              </g>
            )
          })}

          {shownNodes.map((n) => {
            const dim = neighbors != null && !neighbors.has(n.id)
            const hot = active === n.id
            const pick = () => onFocus?.(focus === n.id ? null : n.id)
            return (
              <g
                key={n.id}
                opacity={dim ? 0.28 : 1}
                onMouseEnter={() => setHover(n.id)}
                onMouseLeave={() => setHover(null)}
                onPointerDown={(e) => e.stopPropagation()}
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
                {/* C-P1-3：名字先按圆挑字号，放不下才中间省略；全名靠 title 与悬停气泡 */}
                <text
                  x={n.x}
                  y={n.y}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={labelOf(n.name, n.r).size}
                  fill={n.isolated ? 'var(--color-ink-soft)' : 'var(--color-surface)'}
                  className="select-none"
                  fontWeight={600}
                >
                  {labelOf(n.name, n.r).label}
                </text>
                {hover === n.id && labelOf(n.name, n.r).truncated && (
                  <g pointerEvents="none">
                    <rect
                      x={n.x - (n.name.length * 6.4 + 7)}
                      y={n.y - n.r - 22}
                      width={n.name.length * 12.8 + 14}
                      height={18}
                      rx={4}
                      fill="var(--color-surface)"
                      stroke="var(--color-line)"
                    />
                    <text
                      x={n.x}
                      y={n.y - n.r - 13}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={12}
                      fill="var(--color-ink)"
                      className="select-none"
                    >
                      {n.name}
                    </text>
                  </g>
                )}
                {(showRoleText || hover === n.id) && (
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
                )}
              </g>
            )
          })}
        </svg>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-small text-ink-soft">
        {/* 0.5.2（批次 C · D6）：线型规则压成一行 —— 和图区 desc 里那句分工，
            desc 讲"这图怎么用"，这一行只管"线怎么读" */}
        <span data-testid="nf-graph-legend">
          实线 一般 · 虚线 对立 / 竞争{isolated.length > 0 ? ' · 灰虚线圆 还没连线' : ''}
        </span>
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
    </div>
  )
}

