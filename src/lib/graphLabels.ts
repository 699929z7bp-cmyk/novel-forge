/**
 * 关系图上的边标签（「盟友 · 第7章」）该不该画。
 *
 * 12 个人、8 条线时，圆环中段的标签必然互相压：实测 960×620 下 3 处重叠
 * （「敌对 · 第5章」压「盟友 · 第6章」这种），文字叠成一团比不显示更糟。
 * 这里按「先画的先占位」做一次贪心避让：跟已放下的标签、任何人物节点、
 * 任何人物名字都撞，就这一条不画字（线和 title 仍在，悬停可看）。
 */

export interface LabelBox {
  x: number
  y: number
  w: number
  h: number
}

export interface EdgeLabelInput {
  id: number
  /** 标签文字，如「盟友 · 第7章」 */
  text: string
  x: number
  y: number
}

export interface NodeObstacle {
  /** 圆心 */
  x: number
  y: number
  /** 圆半径 */
  r: number
  /** 名字（画在圆下方，算进障碍） */
  name: string
}

const CN = /[\u3000-\u9fff\uff00-\uffef]/

/** 粗估文字宽度：中文按 12px，其余按 6.6px（fontSize 12 的 SVG 文本） */
export function estimateTextWidth(text: string, fontSize = 12): number {
  let w = 0
  for (const ch of text) w += CN.test(ch) ? fontSize : fontSize * 0.55
  return w
}

const boxOf = (x: number, y: number, w: number, h: number): LabelBox => ({
  x: x - w / 2,
  y: y - h / 2,
  w,
  h,
})

const hit = (a: LabelBox, b: LabelBox): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/** 节点圆 + 圆下名字都算障碍（名字默认画在圆下方 12px 处） */
export function nodeBoxes(nodes: NodeObstacle[], fontSize = 12): LabelBox[] {
  const out: LabelBox[] = []
  for (const n of nodes) {
    out.push({ x: n.x - n.r - 3, y: n.y - n.r - 3, w: (n.r + 3) * 2, h: (n.r + 3) * 2 })
    if (n.name) {
      const w = estimateTextWidth(n.name, fontSize)
      out.push(boxOf(n.x, n.y + n.r + 12, w, fontSize + 4))
    }
  }
  return out
}

/**
 * 两遍贪心：先按「盟友 · 第7章」试，放不下的再用「盟友」试一次。
 *
 * 为什么要这样：全文标签在 18 人 25 条的图上只放得下 7 个（实测），其余 18 条线
 * 一个字的类型都看不到，等于白画。第二遍只求把「这条线是什么关系」写出来 ——
 * 章号是次要信息，悬停 title 里还有。实测同样一张图能写到 21 个。
 */
export function pickEdgeLabelsTiered(
  edges: (EdgeLabelInput & { short: string })[],
  nodes: NodeObstacle[],
  fontSize = 12,
  padding = 2,
): Map<number, 'full' | 'short'> {
  const obstacles = nodeBoxes(nodes, fontSize)
  const placed: LabelBox[] = []
  const out = new Map<number, 'full' | 'short'>()

  const tryBox = (text: string, x: number, y: number): boolean => {
    const w = estimateTextWidth(text, fontSize) + padding * 2
    const h = fontSize + 4 + padding
    const box = boxOf(x, y, w, h)
    if (obstacles.some((o) => hit(box, o))) return false
    if (placed.some((o) => hit(box, o))) return false
    placed.push(box)
    return true
  }

  for (const e of edges) {
    const full = (e.text ?? '').trim()
    if (full && tryBox(full, e.x, e.y)) out.set(e.id, 'full')
  }
  for (const e of edges) {
    if (out.has(e.id)) continue
    const short = (e.short ?? '').trim()
    if (short && tryBox(short, e.x, e.y)) out.set(e.id, 'short')
  }
  return out
}

/**
 * 返回可以画字的边 id 集合。
 * edges 顺序即优先级（调用方按「对立先于盟友」之类排好也行，这里照传入顺序）。
 */
export function pickEdgeLabels(
  edges: EdgeLabelInput[],
  nodes: NodeObstacle[],
  fontSize = 12,
  padding = 2,
): Set<number> {
  const obstacles = nodeBoxes(nodes, fontSize)
  const placed: LabelBox[] = []
  const kept = new Set<number>()
  for (const e of edges) {
    const text = (e.text ?? '').trim()
    if (!text) continue
    const w = estimateTextWidth(text, fontSize) + padding * 2
    const h = fontSize + 4 + padding
    const box = boxOf(e.x, e.y, w, h)
    if (obstacles.some((o) => hit(box, o))) continue
    if (placed.some((o) => hit(box, o))) continue
    placed.push(box)
    kept.add(e.id)
  }
  return kept
}
