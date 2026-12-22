/**
 * 关系图上的名字（B8，C-P1-3）。
 *
 * 上一版：`n.name.length > 4 ? n.name.slice(0, 4) : n.name` —— 一条规则把两件事混在一起：
 * 名字太长就砍到 4 个字，且「人物02」「人物12」正好砍成同一个「人物0」，图上认不出谁是谁。
 *
 * 现在拆成三步：
 *   1. 先按这张图里最长的名字把圆点放大一点（`nodeRadius`）—— 名字有地方放，才谈得上不截断；
 *   2. 再按圆的可用宽度挑字号（`nodeFitSize`）—— 4 个字能塞进 9px，就不该用 7px 挤；
 *   3. 实在放不下才截断，且中间省略（`fitLabel`）—— 保住头也保住尾，
 *      「慕容长歌」→「慕容…歌」，而不是「慕容长歌」→「慕容长」。
 *
 * 所有函数都是纯的，宽度用「单位」算（中文 1、西文 0.58），不依赖 DOM 量宽 ——
 * 拖拽、缩放、前后端渲染都得到同一个结果。
 */

/** 字号阶梯：从大到小试，第一个放得下的就是要用的 */
const SIZES = [12, 11, 10, 9.5, 9, 8.5, 8, 7.5, 7] as const

const CJK = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef\u3000-\u303f]/

/** 名字占几个「字宽单位」：中文 1，西文/数字 0.58（大写更宽，0.62 起算更保险） */
export function nameUnits(name: string): number {
  return [...(name ?? '')].reduce((sum, ch) => sum + (CJK.test(ch) ? 1 : /[A-Z]/.test(ch) ? 0.62 : 0.58), 0)
}

/** 圆点半径：人多时给基准值，名字长就往上抬（最多 +10，再大环上就挤了） */
export function nodeRadius(nodeCount: number, longestUnits: number): number {
  const base = nodeCount > 8 ? 17 : nodeCount > 4 ? 20 : 24
  return Math.min(base + 10, Math.max(base, 6 + longestUnits * 4.4))
}

/** 圆内可用宽度（两侧各留 4px 给描边和留白） */
export function usableWidth(r: number): number {
  return Math.max(10, 2 * (r - 4))
}

/** 能放下整个名字的最大字号；放不下返回 null */
export function nodeFitSize(name: string, r: number): number | null {
  const u = nameUnits(name)
  if (!u) return SIZES[0]
  const usable = usableWidth(r)
  for (const size of SIZES) if (u * size <= usable) return size
  return null
}

export interface NodeLabel {
  /** 画在圆里的字 */
  label: string
  /** 字号 */
  size: number
  /** 是否被截过（截了就靠 title / 悬停气泡给全名） */
  truncated: boolean
}

/**
 * 中间省略：保住头和尾。
 * room = 能放几个字（含省略号自己占的那一格）。
 */
export function middleEllipsis(name: string, room: number): string {
  const chars = [...name]
  if (chars.length <= room) return name
  if (room <= 2) return `${chars[0]}…`
  const head = Math.ceil((room - 1) / 2)
  const tail = room - 1 - head
  return `${chars.slice(0, head).join('')}…${tail > 0 ? chars.slice(-tail).join('') : ''}`
}

export function nodeLabel(name: string, r: number): NodeLabel {
  const raw = (name ?? '').trim()
  if (!raw) return { label: '', size: SIZES[0], truncated: false }
  const size = nodeFitSize(raw, r)
  if (size != null) return { label: raw, size, truncated: false }
  // 最小字号也放不下：按最小字号算能放几个字，中间省略
  const room = Math.max(2, Math.floor(usableWidth(r) / SIZES[SIZES.length - 1]))
  return { label: middleEllipsis(raw, room), size: SIZES[SIZES.length - 1], truncated: true }
}

/** 椭圆周长（Ramanujan 近似，误差 < 0.02%） */
export function ellipsePerimeter(rx: number, ry: number): number {
  const a = Math.max(1, rx)
  const b = Math.max(1, ry)
  return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)))
}

/**
 * 环上还能塞多大的圆点。
 *
 * 30 个人 / 4 个字的名字：名字要地方，圆就得大；但圆一大，等角度摆 30 个就会在椭圆两端
 * 互相压住（两端弧长最短，实测截图左上角三个圆叠在一起）。所以半径先按周长算上限：
 * 每个节点至少要分到 `2r + gap` 的弧长。
 */
export function ringRadius(rx: number, ry: number, count: number, want: number, gap = 8, floor = 12): number {
  if (count <= 1) return want
  const per = ellipsePerimeter(rx, ry) / count
  return Math.max(floor, Math.min(want, (per - gap) / 2))
}

/**
 * 按**弧长**等分圆周（不是等角度）。
 * 等角度在椭圆两端会挤成一堆 —— 弧度一样，弧长不一样。
 */
export function ringAngles(rx: number, ry: number, count: number, steps = 1440): number[] {
  if (count <= 0) return []
  const start = -Math.PI / 2
  const t: number[] = []
  const cum: number[] = [0]
  for (let i = 0; i <= steps; i++) t.push(start + (i * 2 * Math.PI) / steps)
  for (let i = 1; i <= steps; i++) {
    const dx = rx * (Math.cos(t[i]) - Math.cos(t[i - 1]))
    const dy = ry * (Math.sin(t[i]) - Math.sin(t[i - 1]))
    cum.push(cum[i - 1] + Math.hypot(dx, dy))
  }
  const total = cum[steps]
  const out: number[] = []
  let j = 0
  for (let k = 0; k < count; k++) {
    const target = (total * k) / count
    while (j < steps - 1 && cum[j + 1] < target) j++
    const span = cum[j + 1] - cum[j] || 1
    const f = (target - cum[j]) / span
    out.push(t[j] + (t[j + 1] - t[j]) * f)
  }
  return out
}
