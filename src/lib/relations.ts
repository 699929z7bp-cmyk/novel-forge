import type { CharacterRow, RelationRow } from '../db/types'

/** 关系类型固定一档，方便图例和筛选；自定义类型也允许（不在这张表里的照原样显示） */
export const RELATION_TYPES = ['血缘', '婚姻', '盟友', '对立', '师徒', '上下级', '暗恋', '竞争'] as const

export interface GraphNode {
  id: number
  name: string
  role: string
  x: number
  y: number
  r: number
}

export interface GraphEdge {
  id: number
  from: GraphNode
  to: GraphNode
  type: string
  sinceChapter: number | null
  /** 连线标签位置（中点，略向法线推一点，避免压线） */
  lx: number
  ly: number
  note: string
}

export interface GraphLayout {
  nodes: GraphNode[]
  edges: GraphEdge[]
  /** 一条关系都没有的人物 */
  isolated: CharacterRow[]
  width: number
  height: number
}

/**
 * 圆形布局。
 * 不用力导向：力导向每次刷新位置都变，作者记不住谁在哪，反而不如固定的圆环。
 * 主角落在上方（-90°），其余按人物创建顺序顺时针排。
 */
export function layoutGraph(
  characters: CharacterRow[],
  relations: RelationRow[],
  opts: { width?: number; height?: number } = {},
): GraphLayout {
  const width = opts.width ?? 520
  const height = opts.height ?? 320
  const byId = new Map<number, CharacterRow>()
  characters.forEach((c) => c.id != null && byId.set(c.id, c))

  const edgesRaw = relations.filter((r) => byId.has(r.fromId) && byId.has(r.toId))
  const linked = new Set<number>()
  edgesRaw.forEach((r) => {
    linked.add(r.fromId)
    linked.add(r.toId)
  })

  const inGraph = characters.filter((c) => c.id != null && linked.has(c.id))
  const isolated = characters.filter((c) => c.id == null || !linked.has(c.id))

  const nodeCount = inGraph.length
  const cx = width / 2
  const cy = height / 2
  const rx = Math.max(60, width / 2 - 74)
  const ry = Math.max(48, height / 2 - 62)
  const radius = nodeCount > 8 ? 17 : nodeCount > 4 ? 20 : 24

  const nodes: GraphNode[] = inGraph.map((c, i) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / Math.max(1, nodeCount)
    return {
      id: c.id!,
      name: c.name || '未命名',
      role: c.role || '未定',
      x: cx + rx * Math.cos(angle),
      y: cy + ry * Math.sin(angle),
      r: radius,
    }
  })
  const nodeById = new Map(nodes.map((n) => [n.id, n]))

  // 同一对人物之间可能有多条关系（先盟友后对立），按序号把标签错开
  const pairSeen = new Map<string, number>()
  const edges: GraphEdge[] = edgesRaw.flatMap((r) => {
    const from = nodeById.get(r.fromId)
    const to = nodeById.get(r.toId)
    if (!from || !to) return []
    const key = [Math.min(r.fromId, r.toId), Math.max(r.fromId, r.toId)].join('-')
    const idx = pairSeen.get(key) ?? 0
    pairSeen.set(key, idx + 1)

    const mx = (from.x + to.x) / 2
    const my = (from.y + to.y) / 2
    const dx = to.x - from.x
    const dy = to.y - from.y
    const len = Math.hypot(dx, dy) || 1
    // 法线方向推开一点，多重边依次加宽
    const push = 10 + idx * 14
    return [
      {
        id: r.id ?? r.fromId * 1000 + r.toId,
        from,
        to,
        type: r.type || '关系',
        sinceChapter: r.sinceChapter ?? null,
        lx: mx - (dy / len) * push,
        ly: my + (dx / len) * push,
        note: r.note,
      },
    ]
  })

  return { nodes, edges, isolated, width, height }
}

const ROLE_TONE: Record<string, string> = {
  主角: '#0f9b8e',
  主要对手: '#c2801a',
  终极对手: '#d1473f',
  助力者: '#6d9a35',
  情感线: '#c2457f',
  对照组: '#8a8378',
}

export function roleColor(role: string): string {
  return ROLE_TONE[role] ?? '#8a8378'
}

/** 谱系图覆盖率：有多少人物至少有一条关系 */
export function relationCoverage(
  characters: CharacterRow[],
  relations: RelationRow[],
): { linked: number; total: number } {
  const ids = new Set(characters.map((c) => c.id))
  const linked = new Set<number>()
  relations.forEach((r) => {
    if (ids.has(r.fromId) && ids.has(r.toId)) {
      linked.add(r.fromId)
      linked.add(r.toId)
    }
  })
  return { linked: linked.size, total: characters.length }
}
