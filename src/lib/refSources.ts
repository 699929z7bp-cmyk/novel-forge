/**
 * 引用索引的来源注册表（第 10 批 #13）。
 *
 * 正文 → 设定的索引（`settingIndex.ts` 的 Aho–Corasick）以前把「哪几张表进词表、
 * 每张表认哪些词」写死在四处：`RefSourceTable` 联合类型、`patternsFrom` 的五个 push、
 * `loadRefContext` 的五个 `db.x.where(...)`、`chapterSettingBrief` 的三张 Record。
 * 加第 6 个来源（比如「伏笔」）要改四处，漏一处不会报错 —— 只是那类条目永远显示「未引用」。
 *
 * 这里收成一张表：**一个来源 = 一行**。
 *
 * 三条口径写在数据里，不再靠注释口口相传：
 *   1. 金手指只认正名 —— 能力名多是短语，别名一多误报跟着涨；
 *   2. 数值表只认正名，`unitAliases`（栋/幢、元/块）是**单位**的同义写法，
 *      不是这条数值的名字，拿它进词表会把「七幢」算成「七栋」被引用；
 *   3. 势力目前没有别名字段（v21 删了 members、也没加 aliases），`aliasKeys` 就是空的 ——
 *      想加别名字段，先在 `settingFields` 里加，再在这里加一行，`tests/refSources.test.ts` 会对着两份表核。
 */

import type { ID } from '../db/types'
import type { SettingTabId } from './settingFields'

export type RefSourceTable = 'terms' | 'factions' | 'goldenFingers' | 'characters' | 'numericFacts'

export interface RefSource {
  /** 库表名，也是 settingRefs.sourceTable 里存的值 */
  table: RefSourceTable
  /** 人看的名字：列表、细纲清单、图例共用这一个词 */
  label: string
  /** 跳回哪一栏；人物不在设定页，走人物页（null = 不在设定页） */
  tab: SettingTabId | null
  /** 正名字段 */
  nameKey: string
  /** 算作「同一个实体」的别名字段；空数组 = 只认正名 */
  aliasKeys: string[]
  /** 细纲清单里的展示顺序：人物、势力先看，名词数值垫底 */
  order: number
}

export const REF_SOURCES: readonly RefSource[] = [
  { table: 'characters', label: '人物', tab: null, nameKey: 'name', aliasKeys: ['aliases'], order: 1 },
  { table: 'factions', label: '势力', tab: '势力', nameKey: 'name', aliasKeys: [], order: 2 },
  { table: 'goldenFingers', label: '金手指', tab: '金手指', nameKey: 'name', aliasKeys: [], order: 3 },
  { table: 'terms', label: '名词', tab: '名词表', nameKey: 'name', aliasKeys: ['aliases'], order: 4 },
  { table: 'numericFacts', label: '数值', tab: '数值表', nameKey: 'name', aliasKeys: [], order: 5 },
] as const

const byTable = new Map<string, RefSource>(REF_SOURCES.map((s) => [s.table, s]))

export const refSourceOf = (table: string): RefSource | undefined => byTable.get(table)

export const refLabel = (table: string): string => byTable.get(table)?.label ?? table

/** 细纲「本章设定清单」的分组顺序 */
export const REF_ORDER: readonly RefSourceTable[] = [...REF_SOURCES].sort((a, b) => a.order - b.order).map((s) => s.table)

/**
 * 一条设定的落地地址。
 *
 * 以前细纲清单对谁都拼 `/setting?tab=人物&id=…` —— 「人物」不是设定栏，
 * 点下去落在设定页默认栏，等于没跳。现在按来源分派：人物去人物页，其余去设定页那一栏。
 */
export function refHref(table: string, id: ID): string {
  const src = byTable.get(table)
  if (!src) return '/setting'
  if (!src.tab) return src.table === 'characters' ? `/characters?id=${id}` : '/setting'
  return `/setting?tab=${encodeURIComponent(src.tab)}&id=${id}`
}

/** 一条记录上「算名字的词」：正名 + 各别名字段里的词，去空去重 */
export function refWordsOf(src: RefSource, row: Record<string, unknown>): { name: string; aliases: string[] } {
  const name = String(row[src.nameKey] ?? '').trim()
  const aliases: string[] = []
  for (const k of src.aliasKeys) {
    const v = row[k]
    if (Array.isArray(v)) for (const x of v) aliases.push(String(x ?? ''))
    else if (typeof v === 'string' && v.trim()) aliases.push(v)
  }
  return { name, aliases }
}
