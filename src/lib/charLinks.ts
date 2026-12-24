/**
 * 一个人身上的关系线（0.1.84）：档案弹窗和卡片徽章都要回答「他有几条线、各是什么」。
 *
 * 库里的关系是单向行（fromId → toId），但作者脑子里存的是「和谁、什么关系」，
 * 方向只在「谁主动」有意义的类型（师徒 / 上下级 / 暗恋）里才要紧，所以这里
 * 一律按「这个人」的视角摆平：out = 他指向别人，in = 别人指向他。
 *
 * 为什么不再开一个「关系表」：页面下方已有完整的 RelationEditor，这里只做反查摘要，
 * 不承担编辑职责——两处改同一份数据只会互相覆盖。
 */
import type { CharacterRow, RelationRow } from '../db/types'

export interface CharLink {
  id: number
  /** out：他 → 对方；in：对方 → 他 */
  dir: 'out' | 'in'
  otherId: number
  otherName: string
  type: string
  note: string
  sinceChapter: number | null
}

export interface CharLinkDigest {
  items: CharLink[]
  total: number
  /** 按类型计数，多的在前；同数按类型名，方便「他主要是对手还是盟友」一眼看出来 */
  byType: Array<{ type: string; count: number }>
}

export function charLinks(
  charId: number | null | undefined,
  characters: CharacterRow[],
  relations: RelationRow[],
): CharLinkDigest {
  if (charId == null) return { items: [], total: 0, byType: [] }
  const nameOf = new Map<number, string>()
  characters.forEach((c) => {
    if (c.id != null) nameOf.set(c.id, c.name || '未命名')
  })

  const items: CharLink[] = []
  for (const r of relations) {
    if (r.fromId !== charId && r.toId !== charId) continue
    const dir: 'out' | 'in' = r.fromId === charId ? 'out' : 'in'
    const otherId = dir === 'out' ? r.toId : r.fromId
    items.push({
      id: r.id ?? -1,
      dir,
      otherId,
      // 对方被删了也要留一行：谱系图里那种「线还在、人没了」的 ghost，作者得看得见
      otherName: nameOf.get(otherId) ?? '（已删除）',
      type: r.type || '关系',
      note: r.note ?? '',
      sinceChapter: r.sinceChapter ?? null,
    })
  }

  items.sort(
    (a, b) =>
      a.type.localeCompare(b.type, 'zh-Hans-CN') ||
      a.otherName.localeCompare(b.otherName, 'zh-Hans-CN'),
  )

  const counts = new Map<string, number>()
  items.forEach((x) => counts.set(x.type, (counts.get(x.type) ?? 0) + 1))
  const byType = [...counts.entries()]
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type, 'zh-Hans-CN'))

  return { items, total: items.length, byType }
}

/** 摘要行：「共 3 条 · 对立 2 · 盟友 1」；一条都没有时给空串，调用方自己写空态 */
export function charLinkSummary(d: CharLinkDigest): string {
  if (d.total === 0) return ''
  const parts = d.byType.map((x) => `${x.type} ${x.count}`)
  return `共 ${d.total} 条 · ${parts.join(' · ')}`
}

/** 说明太长会把一行撑成三行，摘要里只留前 N 个字 */
export function clipNote(note: string, n = 42): string {
  const s = String(note ?? '').replace(/\s+/g, ' ').trim()
  return s.length > n ? `${s.slice(0, n)}…` : s
}
