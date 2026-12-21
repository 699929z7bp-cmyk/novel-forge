import type { FactionRow } from '../db/types'

/**
 * 势力关系图（处理清单 7.2「画关系图」）。
 *
 * 为什么单独画一张：盟友 / 敌对写在每条势力的标签里，两条势力的说法可以不一致
 * （A 写 B 是盟友，B 没写 A），一列标签看不出「谁跟谁打」。
 * 这张图只做两件事：把边画出来，把只说了一半的边标出来。
 *
 * 不引第三方图库：圆形布局 + 直线，节点 12 个以内够用，超出就退化成列表。
 */
const R = 132
const W = 640
const H = 380
const CX = W / 2
const CY = H / 2

export function FactionGraph({
  rows,
  onPick,
}: {
  rows: FactionRow[]
  onPick?: (id: number) => void
}) {
  const named = rows.filter((r) => (r.name ?? '').trim())
  const byName = new Map(named.map((r) => [r.name.trim(), r]))
  const idToName = new Map(rows.filter((r) => r.id != null).map((r) => [r.id as number, (r.name ?? '').trim()]))

  /**
   * 一条势力的盟友 / 敌对，解析成名字列表。
   *
   * id 优先：名字改过、或某人手输了别字，id 仍然指向同一条势力 —— 图上那条线不该消失。
   * 只有 ids 全空（老数据还没迁移）时才退回名字数组。
   */
  const relationNames = (r: FactionRow, field: 'allies' | 'enemies'): string[] => {
    const ids = (field === 'allies' ? r.alliesId : r.enemiesId) ?? []
    const fromIds = ids.map((id) => idToName.get(id)).filter((x): x is string => Boolean(x && x.trim()))
    const names = ((r[field] ?? []) as string[]).map((x) => (x ?? '').trim()).filter(Boolean)
    // 锚比名字短，说明锚落后了一版（作者刚删/加了名字还没对齐）：这时以名字为准，
    // 宁可少用一次 id，也不能让图少画一条作者明明写了的线
    if (fromIds.length && fromIds.length >= names.length) return fromIds
    return names
  }
  const nodes = named.slice(0, 12)
  const pos = new Map<string, { x: number; y: number }>()
  nodes.forEach((r, i) => {
    const a = (Math.PI * 2 * i) / Math.max(1, nodes.length) - Math.PI / 2
    pos.set(r.name.trim(), { x: CX + R * Math.cos(a), y: CY + R * Math.sin(a) })
  })

  type Edge = { a: string; b: string; kind: 'ally' | 'enemy'; oneSided: boolean }
  const edges: Edge[] = []
  const seen = new Set<string>()
  for (const r of nodes) {
    const self = r.name.trim()
    for (const [field, kind] of [
      ['allies', 'ally'],
      ['enemies', 'enemy'],
    ] as const) {
      for (const other of relationNames(r, field)) {
        if (!other || other === self || !pos.has(other)) continue
        const key = [self, other].sort().join('|') + kind
        if (seen.has(key)) continue
        seen.add(key)
        const peer = byName.get(other)
        const back = peer ? relationNames(peer, field).includes(self) : false
        edges.push({ a: self, b: other, kind, oneSided: !back })
      }
    }
  }

  const allies = edges.filter((e) => e.kind === 'ally').length
  const enemies = edges.filter((e) => e.kind === 'enemy').length
  const oneSided = edges.filter((e) => e.oneSided).length

  if (named.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-line px-3 py-4 text-small leading-relaxed text-ink-soft">
        还没有势力。先建两条（一方一敌），这张图才有边可画。
      </p>
    )
  }

  if (nodes.length < named.length) {
    return (
      <p className="rounded-lg border border-line bg-paper/40 px-3 py-2 text-small leading-relaxed text-ink-soft">
        势力有 {named.length} 条，超过 12 条时关系图会挤成一团 —— 先在图外按类型筛，或把次要势力并进备注。
      </p>
    )
  }

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`势力关系图：${nodes.length} 个势力，${allies} 条盟友关系，${enemies} 条敌对关系`}
          className="h-auto w-full min-w-[420px] max-w-[640px]"
        >
          {edges.map((e) => {
            const pa = pos.get(e.a)!
            const pb = pos.get(e.b)!
            return (
              <line
                key={`${e.a}-${e.b}-${e.kind}`}
                x1={pa.x}
                y1={pa.y}
                x2={pb.x}
                y2={pb.y}
                stroke={e.kind === 'ally' ? 'currentColor' : '#dc2626'}
                strokeOpacity={e.oneSided ? 0.35 : 0.8}
                strokeWidth={e.kind === 'ally' ? 1.4 : 1.8}
                strokeDasharray={e.kind === 'enemy' ? '5 4' : undefined}
                className={e.kind === 'ally' ? 'text-brand' : undefined}
              />
            )
          })}
          {nodes.map((r) => {
            const name = r.name.trim()
            const p = pos.get(name)!
            return (
              <g
                key={name}
                transform={`translate(${p.x},${p.y})`}
                onClick={() => r.id != null && onPick?.(r.id)}
                className={onPick ? 'cursor-pointer' : undefined}
              >
                <circle r={9} className="fill-surface stroke-brand/50" strokeWidth={1.4} />
                <text
                  y={-14}
                  textAnchor="middle"
                  className="fill-current text-micro text-ink"
                  style={{ fontSize: 11 }}
                >
                  {name.length > 8 ? `${name.slice(0, 8)}…` : name}
                </text>
                <text
                  y={24}
                  textAnchor="middle"
                  className="fill-current text-ink-soft"
                  style={{ fontSize: 9 }}
                >
                  {r.type || '其他'}
                </text>
              </g>
            )
          })}
        </svg>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-small text-ink-soft">
        <span className="tabular-nums">
          盟友 {allies} 条 · 敌对 {enemies} 条
        </span>
        <span className="inline-flex items-center gap-1">
          <svg width="18" height="6" aria-hidden="true">
            <line x1="0" y1="3" x2="18" y2="3" className="stroke-brand" strokeWidth="1.4" />
          </svg>
          盟友
        </span>
        <span className="inline-flex items-center gap-1">
          <svg width="18" height="6" aria-hidden="true">
            <line x1="0" y1="3" x2="18" y2="3" stroke="#dc2626" strokeWidth="1.8" strokeDasharray="5 4" />
          </svg>
          敌对
        </span>
        {oneSided > 0 && (
          <span className="text-warn-ink-soft">
            有 {oneSided} 条关系只说了一半（A 写了 B，B 没写回 A）—— 画成淡线
          </span>
        )}
        <span className="text-ink-soft/75">关系只在势力表里维护，名词表不重复登记</span>
      </div>
    </div>
  )
}
