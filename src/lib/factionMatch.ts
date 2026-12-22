import type { CharacterRow, FactionRow, ID } from '../db/types'

/**
 * 「这个人属于哪个势力」的正面判定。
 *
 * 0.1.41 起人物档案多写了 factionId（势力改名时级联同步），但阵营名一直是自由文本 ——
 * 于是同一件事有两份数据：id 认得出、名字认不出，或者反过来。
 * 势力页反查成员、自检的「阵营对不上」都必须走这一条口径，别再各写一遍 trim 比较。
 */

/** 名字比对口径：去首尾空白 + 去所有空白（「青云 宗」与「青云宗」算同一家） */
export const factionKey = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, '')

/** 这个人物是否挂在这个势力下：id 命中，或名字命中 */
export function characterInFaction(
  c: Pick<CharacterRow, 'faction' | 'factionId'>,
  f: Pick<FactionRow, 'id' | 'name'>,
): boolean {
  if (f.id != null && c.factionId != null && c.factionId === f.id) return true
  const a = factionKey(c.faction)
  const b = factionKey(f.name)
  return a !== '' && b !== '' && a === b
}

/** 势力名下的人（顺序按传入顺序，调用方自己排） */
export function factionMembers<C extends Pick<CharacterRow, 'faction' | 'factionId'>>(
  characters: C[],
  f: Pick<FactionRow, 'id' | 'name'>,
): C[] {
  return characters.filter((c) => characterInFaction(c, f))
}

/** 按名字找势力（给阵营选择器回填 factionId 用；找不到就返回 null） */
export function findFactionByName<F extends Pick<FactionRow, 'id' | 'name'>>(
  factions: F[],
  name: string | null | undefined,
): F | null {
  const k = factionKey(name)
  if (!k) return null
  return factions.find((f) => factionKey(f.name) === k) ?? null
}

export interface StrayFaction {
  id: ID
  name: string
  faction: string
}

/**
 * 阵营名填了、但势力表里没有这一条的人。
 * 这类人有两种成因：错字，或者势力改名时的历史数据 —— 表现都是「势力页反查不到他」。
 */
export function strayFactionCharacters(
  characters: Pick<CharacterRow, 'id' | 'name' | 'faction' | 'factionId'>[],
  factions: Pick<FactionRow, 'id' | 'name'>[],
): StrayFaction[] {
  const byName = new Set(factions.map((f) => factionKey(f.name)).filter(Boolean))
  const byId = new Set(factions.map((f) => f.id).filter((x): x is ID => x != null))
  const out: StrayFaction[] = []
  for (const c of characters) {
    if (c.id == null) continue
    const raw = (c.faction ?? '').trim()
    if (!raw) continue
    if (byName.has(factionKey(raw))) continue
    if (c.factionId != null && byId.has(c.factionId)) continue
    out.push({ id: c.id, name: c.name ?? '', faction: raw })
  }
  return out
}
