/**
 * 关系区按类型分组（0.1.85）。
 *
 * 一页只排 10 条的时候，20 条线要靠「再显示 10 条」翻页 —— 作者翻着翻着就忘了自己在找哪一类。
 * 线一多，人真正想的是「他的对头有几个、盟友有几个」，而不是「第 11 到 20 条是谁」。
 * 所以超过一页就换成分组视图：组头一行一类，点一下收放，一次只看一类。
 *
 * 排序有讲究：
 *   - 组按条数降序、同数按类型名拼音 —— 和档案弹窗里那句摘要同一个口径，两处不会打架
 *   - 组内按建立章升序、没记章的排最后 —— 一类关系按时间铺开，就是这条关系线的演变史
 */
import type { RelationRow } from '../db/types'

export interface RelGroup {
  type: string
  rows: RelationRow[]
  /** 组内没记建立章的条数：图上只标类型，等于这条边没有时间位置 */
  nochapter: number
}

/** 一页（10 条）装不下时才分组：10 条以内一屏看完，加组头只是噪音 */
export const GROUP_MIN = 11

export function shouldGroup(total: number): boolean {
  return Math.max(0, total) >= GROUP_MIN
}

/** 类型为空的行归到「关系」，不让它掉出列表 */
export function typeOf(r: RelationRow): string {
  const t = String(r.type ?? '').trim()
  return t || '关系'
}

export function groupRelations(rows: RelationRow[]): RelGroup[] {
  const map = new Map<string, RelGroup>()
  for (const r of rows) {
    const type = typeOf(r)
    let g = map.get(type)
    if (!g) {
      g = { type, rows: [], nochapter: 0 }
      map.set(type, g)
    }
    g.rows.push(r)
    if (r.sinceChapter == null) g.nochapter += 1
  }

  const groups = [...map.values()]
  for (const g of groups) {
    g.rows.sort((a, b) => {
      const ca = a.sinceChapter ?? Infinity
      const cb = b.sinceChapter ?? Infinity
      if (ca !== cb) return ca < cb ? -1 : 1
      const fa = a.fromId ?? 0
      const fb = b.fromId ?? 0
      if (fa !== fb) return fa - fb
      return (a.id ?? 0) - (b.id ?? 0)
    })
  }
  groups.sort((a, b) => b.rows.length - a.rows.length || a.type.localeCompare(b.type, 'zh-Hans-CN'))
  return groups
}

/** 组头文案：「盟友 · 13 条」「对立 · 7 条（2 条未标章）」 */
export function groupCaption(g: RelGroup): string {
  const n = g.rows.length
  return g.nochapter > 0 ? `${g.type} · ${n} 条（${g.nochapter} 条未标章）` : `${g.type} · ${n} 条`
}

/** 首屏默认只展开条数最多的那一组；没有组时给空数组 */
export function defaultOpenTypes(groups: RelGroup[]): string[] {
  return groups.length > 0 ? [groups[0].type] : []
}

/** 底部那行小字：「共 20 条 · 2 类」 */
export function groupsFoot(groups: RelGroup[], total: number): string {
  if (groups.length === 0) return ''
  return `共 ${Math.max(0, total)} 条 · ${groups.length} 类 —— 点类型收放，一次只看一类`
}
