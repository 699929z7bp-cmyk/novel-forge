import { TERM_TYPES } from './options'

/**
 * 名词表类型收敛（B2-3）。
 *
 * 老库里可能留着「人物 / 势力 / 功法 / 其他」四种类型 —— 这些行不能删，
 * 删了作者就找不到自己写过什么；但也不能继续作为新建选项，
 * 否则「同一实体五处登记」的老问题会原地复发。
 *
 * 所以：写入口只给新的五类，读出口保留旧值，并在界面上说清该去哪维护。
 */

const NEW_TYPES = new Set<string>(TERM_TYPES)

export function isLegacyTermType(t: string | undefined): boolean {
  const v = (t ?? '').trim()
  return v !== '' && !NEW_TYPES.has(v)
}

/** 下拉选项：新的五类在前，库里还留着的旧值补在后（只为了不改坏老条目） */
export function termTypeOptions(used: readonly (string | undefined)[]): string[] {
  const extra: string[] = []
  for (const t of used) {
    const v = (t ?? '').trim()
    if (v && !NEW_TYPES.has(v) && !extra.includes(v)) extra.push(v)
  }
  return [...TERM_TYPES, ...extra]
}

/** 旧类型的一句人话：给去处，不给指责 */
export function legacyTermHint(t: string | undefined): string {
  switch ((t ?? '').trim()) {
    case '人物':
      return '旧类型「人物」：人请到「人物谱系」维护，这里只保留这条名词记录，不再新建。'
    case '势力':
      return '旧类型「势力」：组织与阵营请到「势力」栏维护，那里才有盟友 / 敌对 / 成员。'
    case '组织':
      return '旧类型「组织」：宗门、家族、官府这类请到「势力」栏维护，那里才有盟友 / 敌对 / 成员；这条名词记录留着不影响校验。'
    case '功法':
      return '旧类型「功法」：建议改成「概念」或「物品」，别让同一件事两种叫法。'
    default:
      return isLegacyTermType(t) ? '旧类型：建议改成新六类之一，方便以后统一筛选。' : ''
  }
}

/** 新建时用的默认类型：地名最常用，且不会误导成人物 */
export const DEFAULT_TERM_TYPE = TERM_TYPES[0]
