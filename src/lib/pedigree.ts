import type { CharacterRow, RelationRow } from '../db/types'
import { CHARACTER_ROLES } from './options'
import { relationHubs } from './relations'
import { inferTier } from './charTiers'

/**
 * 人物谱系的体检口径：功能位配额、三件套完成度、关系脏数据。
 * 三个数都来自库里现成的字段，不新增表、不新增输入项 ——
 * 这一页只负责把「你已经写下的东西」里不成立的部分指出来。
 */

export interface RoleNeed {
  role: string
  count: number
  min: number
  max: number
  /** 配额的说法，如「2–3 个」「每卷 1 个」 */
  label: string
  ok: boolean
}

const ROLE_NEED: Record<string, { min: number; max: number; label: string }> = {
  主角: { min: 1, max: 1, label: '1 个' },
  主要对手: { min: 1, max: 8, label: '每卷 1 个' },
  终极对手: { min: 1, max: 1, label: '1 个' },
  助力者: { min: 2, max: 3, label: '2–3 个' },
  情感线: { min: 1, max: 2, label: '1–2 个' },
  对照组: { min: 1, max: 2, label: '1–2 个' },
}

/** 超出上限也算不达标：两个「主角」和缺主角一样是硬伤，收口条与体检条必须同口径 */
export function roleOk(count: number, min: number, max: number): boolean {
  return count >= min && count <= max
}

/**
 * 功能位配额。
 * @param volumeCount 卷数：有卷时「主要对手」按每卷 1 个算上下限；没卷就退回中性口径「至少 1 个」。
 */
export function roleCoverage(characters: CharacterRow[], volumeCount = 0): RoleNeed[] {
  return CHARACTER_ROLES.map((role) => {
    const base = ROLE_NEED[role] ?? { min: 1, max: 9, label: '1 个' }
    const need =
      role === '主要对手' && volumeCount > 0
        ? { min: Math.min(volumeCount, 1), max: volumeCount, label: `每卷 1 个 · ${volumeCount} 卷` }
        : role === '主要对手'
          ? { min: 1, max: base.max, label: '至少 1 个' }
          : base
    const count = characters.filter((c) => (c.role ?? '').trim() === role).length
    return { role, count, min: need.min, max: need.max, label: need.label, ok: roleOk(count, need.min, need.max) }
  })
}

export interface ThreePiece {
  want: boolean
  obstacle: boolean
  curve: boolean
  filled: number
}

/** 三件套：想要什么 / 阻碍是什么 / 和主角的关系变化曲线 */
export function charThree(c: CharacterRow): ThreePiece {
  const has = (v: string | undefined) => !!(v ?? '').trim()
  const want = has(c.want)
  const obstacle = has(c.obstacle)
  const curve = has(c.relationCurve)
  return { want, obstacle, curve, filled: [want, obstacle, curve].filter(Boolean).length }
}

export interface RelationIssue {
  id: number
  kind: 'self' | 'dangling' | 'dup'
  text: string
}

/** 关系里的硬伤：自连、指向已删人物、同两个人同一种关系记了两条 */
export function relationLint(characters: CharacterRow[], relations: RelationRow[]): RelationIssue[] {
  const ids = new Set(characters.map((c) => c.id).filter((id): id is number => id != null))
  const seen = new Set<string>()
  const out: RelationIssue[] = []
  relations.forEach((r) => {
    const id = r.id ?? 0
    if (r.fromId === r.toId) out.push({ id, kind: 'self', text: '自己连自己' })
    if (!ids.has(r.fromId) || !ids.has(r.toId)) {
      out.push({ id, kind: 'dangling', text: '指向已被删掉的人物' })
    }
    const key = [Math.min(r.fromId, r.toId), Math.max(r.fromId, r.toId), r.type].join('|')
    if (seen.has(key)) out.push({ id, kind: 'dup', text: '同两个人同一种关系记了两条' })
    seen.add(key)
  })
  return out
}

export interface PedigreeStats {
  total: number
  linked: number
  isolated: CharacterRow[]
  threeDone: number
  threeMissing: CharacterRow[]
  /**
   * 三件套的分母：只算「主角 / 配角」。
   * 小配角按 TIER_DEFS 只需要 name/role/personality，want·obstacle·relationCurve 全在 may 里 ——
   * 把它算进分母等于天天催一个按设计不该写弧线的人（18 人样本里会虚报 12 个）。
   */
  threeScope: number
  /** 因为是「小配角」而不计入三件套的人数，文案里要写出来 */
  threeSkipped: number
  roles: RoleNeed[]
  rolesOk: number
  issues: RelationIssue[]
  /** 关系最多的人（含主角）：谁是这张网的枢纽（= hubs[0]，老调用点不用改） */
  hub: { name: string; count: number } | null
  /** 枢纽 top3（C-P2-2）：第二名起以前全是暗的；点一下能筛他的关系 */
  hubs: Array<{ id: number; name: string; count: number }>
  /** 没记建立章的关系条数 */
  noChapter: number
}

export function pedigreeStats(
  characters: CharacterRow[],
  relations: RelationRow[],
  volumeCount = 0,
): PedigreeStats {
  const ids = new Set(characters.map((c) => c.id).filter((id): id is number => id != null))
  const deg = new Map<number, number>()
  let noChapter = 0
  relations.forEach((r) => {
    if (ids.has(r.fromId) && ids.has(r.toId)) {
      deg.set(r.fromId, (deg.get(r.fromId) ?? 0) + 1)
      deg.set(r.toId, (deg.get(r.toId) ?? 0) + 1)
    }
    if (r.sinceChapter == null) noChapter += 1
  })

  const isolated = characters.filter((c) => c.id == null || !deg.has(c.id))
  // 三件套只对「主角 / 配角」提要求：小配角的必填是 name/role/personality
  const scope = characters.filter((c) => inferTier(c) !== '小配角')
  const missing = scope.filter((c) => charThree(c).filled < 3)
  const roles = roleCoverage(characters, volumeCount)

  const hubs = relationHubs(characters, relations, 3)
  const hub = hubs.length ? { name: hubs[0].name, count: hubs[0].count } : null

  return {
    total: characters.length,
    linked: characters.length - isolated.length,
    isolated,
    threeDone: scope.length - missing.length,
    threeMissing: missing,
    threeScope: scope.length,
    threeSkipped: characters.length - scope.length,
    roles,
    rolesOk: roles.filter((r) => r.ok).length,
    issues: relationLint(characters, relations),
    hub,
    hubs,
    noChapter,
  }
}

/** 一句话结论：先说最该动的那一处，全绿才说全绿 */
export function pedigreeVerdict(s: PedigreeStats): string {
  if (!s.total) {
    return '还没有人物。先按功能位建 6–8 个：主角 1、终极对手 1、助力者 2–3、情感线 1–2、对照组 1–2。'
  }
  const miss = s.roles.filter((r) => !r.ok)
  if (miss.length) {
    const over = miss.filter((r) => r.count > r.max)
    const short = miss.filter((r) => r.count < r.min)
    const parts: string[] = []
    if (short.length) parts.push(`缺 ${short.map((r) => r.role).join('、')}`)
    if (over.length) parts.push(`超配 ${over.map((r) => r.role).join('、')}`)
    return `功能位没对齐：${parts.join('，')}。功能位重了戏份就散，缺的那一档到中期只能拿别人硬顶。`
  }
  if (s.threeMissing.length) {
    const names = s.threeMissing.slice(0, 3).map((c) => c.name || '未命名').join('、')
    return `${names}${s.threeMissing.length > 3 ? ' 等' : ''} 的三件套还空着。想要 / 阻碍 / 关系曲线空着的人，就是最容易写丢的那几个。`
  }
  if (s.isolated.length) {
    return `${s.isolated
      .slice(0, 3)
      .map((c) => c.name || '未命名')
      .join('、')} 一条关系都没有。孤岛人物要么补一条边，要么删掉 —— 留着只会拖慢出场表。`
  }
  if (s.issues.length) {
    return `关系里有硬伤：${s.issues
      .slice(0, 2)
      .map((i) => i.text)
      .join('、')}。图上看不出来，但导出人物关系表时会多出幽灵边。`
  }
  return '谱系这一块没有硬伤：功能位齐、三件套全、没有孤岛。可以按这张图排出场顺序了。'
}

export interface ArcEntry {
  char: CharacterRow
  /** 排序与展示用的章号：正文实测优先，其次手填；两者都没有 = null */
  firstChapter: number | null
  /** 手填的「计划首次出场章」 */
  plannedFirst: number | null
  /** 正文实测首现章（B1 接入后才有） */
  firstSeen: number | null
  /** 章号是从哪来的：正文实测 / 手填计划 / 都没有 */
  source: 'text' | 'plan' | 'none'
  /** 是否已有章号（实测或计划） */
  onStage: boolean
  three: ThreePiece
}

/**
 * 弧线速览排序：按「正文实测首现」排，没实测再退到手填计划。
 *
 * 为什么实测优先：手填章号是打算，正文才是事实。一个人物手填第 1 章、
 * 实际第 9 章才露面，弧线仍该排在第九位 —— 否则作者按这张图排节奏，
 * 排出来的是他的计划表，不是读者看到的登场顺序。
 *
 * @param seen 可选：`characterSeen()` 的产物。不传就退化为「按手填排」（旧行为）。
 */
export function arcOrder(
  characters: CharacterRow[],
  seen?: Map<number, { firstSeen: number | null }>,
): ArcEntry[] {
  return characters
    .map((char) => {
      const planned = char.firstChapter ?? null
      const firstSeen = char.id != null ? (seen?.get(char.id)?.firstSeen ?? null) : null
      const firstChapter = firstSeen ?? planned
      return {
        char,
        firstChapter,
        plannedFirst: planned,
        firstSeen,
        source: firstSeen != null ? ('text' as const) : planned != null ? ('plan' as const) : ('none' as const),
        onStage: firstChapter != null,
        three: charThree(char),
      }
    })
    .sort((a, b) => {
      const aa = a.firstChapter ?? Number.MAX_SAFE_INTEGER
      const bb = b.firstChapter ?? Number.MAX_SAFE_INTEGER
      return aa - bb || (a.char.id ?? 0) - (b.char.id ?? 0)
    })
}