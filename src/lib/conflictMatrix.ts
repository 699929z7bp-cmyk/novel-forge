/**
 * 群像冲突矩阵（B11）：人物 × 人物，格子写「这两人之间有什么关系」。
 *
 * 为什么值得单独做一张表：
 *   关系图能看出「谁和谁连着」，看不出「谁和谁**从来没连过**」。
 *   而群像长书最隐性的缺陷就是这个 —— 八个人的阵营里有一对从头到尾没交集，
 *   读起来那个人就是「跟着出场的道具」，图上却一点异常都没有（两个点都在）。
 *
 * 三条口径：
 *   1. 一对人可以有多条关系（B7 起允许「先盟友后对立」），矩阵按「对」聚合，格子写全部类型；
 *   2. 强度只做区分轻重，不做文学判断：对立 3 / 竞争 2 / 盟友 2 / 血缘 2 / 婚姻 2 / 其余 1；
 *   3. 缺口只报「主线人物之间」的空格 —— 30 人的书里 435 对，配角没交集是正常的。
 */
import type { CharacterRow, RelationRow } from '../db/types'

export type PairFamily = 'clash' | 'bond' | 'rank' | 'other'

/** 主线功能位：这几类人之间没有关系才是问题 */
export const MAIN_ROLES = ['主角', '主要对手', '终极对手', '情感线'] as const

const FAMILY: Record<string, PairFamily> = {
  对立: 'clash',
  竞争: 'clash',
  盟友: 'bond',
  血缘: 'bond',
  婚姻: 'bond',
  暗恋: 'bond',
  师徒: 'rank',
  上下级: 'rank',
}

const WEIGHT: Record<string, number> = {
  对立: 3,
  竞争: 2,
  盟友: 2,
  血缘: 2,
  婚姻: 2,
  暗恋: 1,
  师徒: 1,
  上下级: 1,
}

export const FAMILY_LABEL: Record<PairFamily, string> = {
  clash: '冲突',
  bond: '亲近',
  rank: '从属',
  other: '其他',
}

const FAMILY_RANK: Record<PairFamily, number> = { clash: 3, bond: 2, rank: 1, other: 0 }

export function familyOf(type: string): PairFamily {
  return FAMILY[type] ?? 'other'
}

export function weightOf(type: string): number {
  return WEIGHT[type] ?? 1
}

/** 无序对的键：A-B 与 B-A 是同一格 */
export function pairKey(a: number, b: number): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`
}

export interface MatrixPerson {
  id: number
  name: string
  role: string
  /** 主线人物：缺口只在这几类人之间找 */
  main: boolean
}

export interface MatrixCell {
  types: string[]
  /** 最早建立章（没标章的算 null） */
  since: number | null
  note: string
  family: PairFamily
  weight: number
}

export interface MatrixGap {
  a: MatrixPerson
  b: MatrixPerson
}

export interface Matrix {
  people: MatrixPerson[]
  /** 键 = pairKey(a, b) */
  cells: Map<string, MatrixCell>
  /** 可能的关系对数 n(n-1)/2 */
  pairs: number
  /** 真的连过的对数 */
  linked: number
  /** 覆盖率的整数百分比 */
  density: number
  /** 主线人物之间一条关系都没有的对 */
  gaps: MatrixGap[]
  /** 有主线人物但一条关系都没有的（孤岛，先于矩阵要处理） */
  islands: MatrixPerson[]
}

export interface MatrixOptions {
  /** 只保留主线人物（6 人以内时最舒服） */
  onlyMain?: boolean
  /** 最多几人（默认 24：24×24 的格子在 960 里还能读） */
  max?: number
}

/**
 * 建矩阵。人物顺序按传入顺序（页面上是「按功能位」排好的），不在这里重排。
 */
export function buildMatrix(
  chars: CharacterRow[],
  relations: RelationRow[],
  opts: MatrixOptions = {},
): Matrix {
  const max = opts.max ?? 24
  let list = chars.filter((c) => c.id != null) as (CharacterRow & { id: number })[]
  if (opts.onlyMain) list = list.filter((c) => (MAIN_ROLES as readonly string[]).includes(c.role ?? ''))
  list = list.slice(0, max)

  const people: MatrixPerson[] = list.map((c) => ({
    id: Number(c.id),
    name: c.name ?? '',
    role: c.role ?? '',
    main: (MAIN_ROLES as readonly string[]).includes(c.role ?? ''),
  }))
  const inScope = new Set(people.map((p) => p.id))

  const cells = new Map<string, MatrixCell>()
  for (const r of relations) {
    const a = Number(r.fromId)
    const b = Number(r.toId)
    if (a === b || !inScope.has(a) || !inScope.has(b)) continue
    const key = pairKey(a, b)
    const type = r.type ?? ''
    const since = typeof r.sinceChapter === 'number' ? r.sinceChapter : null
    const cur = cells.get(key)
    if (!cur) {
      cells.set(key, { types: [type], since, note: r.note ?? '', family: familyOf(type), weight: weightOf(type) })
      continue
    }
    if (!cur.types.includes(type)) cur.types.push(type)
    if (since != null && (cur.since == null || since < cur.since)) cur.since = since
    if (!cur.note && r.note) cur.note = r.note
    const fam = familyOf(type)
    if (FAMILY_RANK[fam] > FAMILY_RANK[cur.family]) cur.family = fam
    cur.weight = Math.max(cur.weight, weightOf(type))
  }

  const n = people.length
  const pairs = (n * (n - 1)) / 2
  const linked = cells.size
  const density = pairs ? Math.round((linked / pairs) * 100) : 0

  const gaps: MatrixGap[] = []
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = people[i]
      const b = people[j]
      if (!a.main || !b.main) continue
      if (cells.has(pairKey(a.id, b.id))) continue
      gaps.push({ a, b })
    }
  }
  // 缺口按「功能位要紧程度」排：主角 vs 对手最要紧
  const ROLE_RANK: Record<string, number> = { 主角: 4, 主要对手: 3, 终极对手: 2, 情感线: 1 }
  const rank = (p: MatrixPerson) => ROLE_RANK[p.role] ?? 0
  gaps.sort((x, y) => rank(y.a) + rank(y.b) - (rank(x.a) + rank(x.b)))

  const touched = new Set<number>()
  for (const key of cells.keys()) {
    const [a, b] = key.split(':').map(Number)
    touched.add(a)
    touched.add(b)
  }
  const islands = people.filter((p) => !touched.has(p.id))

  return { people, cells, pairs, linked, density, gaps, islands }
}

/** 格子里写什么：一种关系写类型，多条收成「盟友+1」（格子只有 54px） */
export function cellLabel(cell: MatrixCell | undefined): string {
  if (!cell) return ''
  if (cell.types.length === 1) return cell.types[0]
  return `${cell.types[0]}+${cell.types.length - 1}`
}

/** 格子的悬停说明：两人 / 全部关系 / 建章 / 备注 */
export function cellTitle(cell: MatrixCell | undefined, a: string, b: string): string {
  if (!cell) return `${a} 与 ${b}：没有任何关系`
  const since = cell.since == null ? '未标建立章' : `第 ${cell.since} 章起`
  return `${a} 与 ${b}：${cell.types.join(' / ')}（${since}）${cell.note ? `\n${cell.note}` : ''}`
}
