import type { CharacterRow, RelationRow } from '../db/types'
import { nameUnits, nodeRadius, ringAngles, ringRadius } from './graphLabel'
import { isDirected } from './relationSemantics'

/** 关系类型固定一档，方便图例和筛选；自定义类型也允许（不在这张表里的照原样显示） */
export const RELATION_TYPES = ['血缘', '婚姻', '盟友', '对立', '师徒', '上下级', '暗恋', '竞争'] as const
/** 自定义类型只允许这几个字：下拉框宽 2 格，长一点就被箭头吃掉（和 B12 同一条规矩） */
export const RELATION_TYPE_MAXLEN = 6
/** 一本书最多自建多少种：超过这个数，下拉框自己就成了一篇设定 */
export const RELATION_TYPE_MAXCOUNT = 12

/** 预设 8 种 + 本书自建的，去重、去空、保序。下拉和筛选都用这一份 */
export function relationTypeOptions(custom?: string[] | null): string[] {
  const out: string[] = [...RELATION_TYPES]
  const seen = new Set(out)
  for (const raw of custom ?? []) {
    const name = String(raw ?? '').trim().slice(0, RELATION_TYPE_MAXLEN)
    if (!name || seen.has(name)) continue
    seen.add(name)
    out.push(name)
    if (out.length >= RELATION_TYPES.length + RELATION_TYPE_MAXCOUNT) break
  }
  return out
}

/**
 * 把一个新类型并进项目自建表（C-P2-1）。
 * 返回 added=false 有两种情况：重名（含预设）和超上限 —— 调用方要用不同文案。
 * 不在这里弹 toast：库层不碰界面，测试也好写。
 */
export function mergeRelationType(
  custom: string[] | null | undefined,
  raw: string,
): { list: string[]; type: string; added: boolean; reason?: 'dup' | 'limit' | 'empty' } {
  const list = (custom ?? []).map((x) => String(x ?? '').trim()).filter(Boolean)
  const name = String(raw ?? '').replace(/\s+/g, '').trim().slice(0, RELATION_TYPE_MAXLEN)
  if (!name) return { list, type: '', added: false, reason: 'empty' }
  if (RELATION_TYPES.includes(name as (typeof RELATION_TYPES)[number]) || list.includes(name)) {
    return { list, type: name, added: false, reason: 'dup' }
  }
  if (list.length >= RELATION_TYPE_MAXCOUNT) return { list, type: name, added: false, reason: 'limit' }
  return { list: [...list, name], type: name, added: true }
}

/**
 * 枢纽 top3（C-P2-2）：以前只报第一名，第二名起全是暗的。
 * 按度数降序，同分按名字拼音，取前 n（默认 3），0 条关系的边不算。
 */
export function relationHubs(
  characters: CharacterRow[],
  relations: RelationRow[],
  n = 3,
): Array<{ id: number; name: string; count: number }> {
  const byId = new Map<number, CharacterRow>()
  characters.forEach((c) => c.id != null && byId.set(c.id, c))
  const deg = new Map<number, number>()
  relations.forEach((r) => {
    if (!byId.has(r.fromId) || !byId.has(r.toId)) return
    deg.set(r.fromId, (deg.get(r.fromId) ?? 0) + 1)
    deg.set(r.toId, (deg.get(r.toId) ?? 0) + 1)
  })
  return [...deg.entries()]
    .filter(([, count]) => count > 0)
    .map(([id, count]) => ({ id, name: byId.get(id)?.name || '未命名', count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-Hans-CN'))
    .slice(0, n)
}

export interface GraphNode {
  id: number
  name: string
  role: string
  x: number
  y: number
  r: number
  /** 一条关系都没有：画成灰虚线点，让「孤岛」在图上真的看得见 */
  isolated?: boolean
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
  /** 同一对人有多条关系时，向外弯出去，别让两条线叠成一条 */
  bend: number
  /** 二次贝塞尔控制点（bend 为 0 时不使用） */
  cx: number
  cy: number
  /** 有向（师徒 / 上下级 / 暗恋）：图上要画箭头；对称的连箭头都不该有 */
  directed: boolean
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
  opts: { width?: number; height?: number; includeIsolated?: boolean } = {},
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

  const connected = characters.filter((c) => c.id != null && linked.has(c.id))
  const isolated = characters.filter((c) => c.id == null || !linked.has(c.id))
  // 默认不画孤岛（老行为）；谱系页显式打开——页面文案说「一条线都没有的人会被忘掉」，
  // 那他至少得在图上占一个灰点，否则看图的人以为网络是完整的。
  const inGraph = opts.includeIsolated ? [...connected, ...isolated] : connected

  const nodeCount = inGraph.length
  const cx = width / 2
  const cy = height / 2
  // 人少的时候收一收圆环，否则两个人被顶到画面上下两头，中间一条长线很空
  // 孤岛多的时候把半径放大一圈，灰点落在连边的人外面，不挤占主网络
  const spread =
    nodeCount <= 2 ? 0.52 : nodeCount <= 4 ? 0.78 : isolated.length > 0 && opts.includeIsolated ? 1.12 : 1
  const rx = Math.min(width / 2 - 58, Math.max(56, (width / 2 - 74) * spread))
  const ry = Math.min(height / 2 - 46, Math.max(44, (height / 2 - 62) * spread))
  // 圆点得放得下名字（B8 / C-P1-3）：以前固定 17px，四个字只能挤到 7px 还被截成「人物0…」。
  // 现在按这张图里最长的名字抬一点，最多比基准大 10，环上不至于互相压住
  const longest = inGraph.reduce((m, c) => Math.max(m, nameUnits(c.name || '未命名')), 0)
  // 圆能多大是周长说了算：30 个节点分一圈，每个至少要有 2r + 8 的弧长，
  // 否则椭圆两端会叠在一起（等角度摆法在两端弧长最短）
  const radius = ringRadius(rx, ry, nodeCount, nodeRadius(nodeCount, longest))
  // 按弧长等分，而不是等角度
  const angles = ringAngles(rx, ry, nodeCount)

  const nodes: GraphNode[] = inGraph.map((c, i) => {
    const angle = angles[i] ?? -Math.PI / 2
    // 只有一个人物时直接放正中，别孤零零挂在顶上
    const single = nodeCount === 1
    return {
      id: c.id!,
      name: c.name || '未命名',
      role: c.role || '未定',
      x: single ? cx : cx + rx * Math.cos(angle),
      y: single ? cy : cy + ry * Math.sin(angle),
      r: radius,
      isolated: c.id == null || !linked.has(c.id),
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
    // 法线（单位）：第一条直线，之后左右交替弯出去
    const nx = -dy / len
    const ny = dx / len
    // 二次贝塞尔的控制点带 2 倍偏移，曲线峰值才约等于 bend
    const side = idx === 0 ? 0 : idx % 2 === 1 ? 1 : -1
    const bend = side * Math.ceil(idx / 2) * 44
    return [
      {
        id: r.id ?? r.fromId * 1000 + r.toId,
        from,
        to,
        type: r.type || '关系',
        sinceChapter: r.sinceChapter ?? null,
        // P2（0.5.7）：直线边（bend 0）原来把字放正中点 —— 圆环布局下所有直径都过圆心，
        // 18 人时中部那几条标签必然叠一起。往 from 挪 38%，标签散到各条弦上，
        // 再由 pickEdgeLabels 做避让（撞节点 / 撞别的标签就不画字，title 仍在）。
        lx: bend === 0 ? from.x + (to.x - from.x) * 0.38 : mx + nx * (bend + Math.sign(bend) * 6),
        ly: bend === 0 ? from.y + (to.y - from.y) * 0.38 : my + ny * (bend + Math.sign(bend) * 6),
        note: r.note,
        bend,
        cx: mx + nx * bend * 2,
        cy: my + ny * bend * 2,
        directed: isDirected(r.type || ''),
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
