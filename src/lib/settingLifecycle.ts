import type { SettingLifecycle } from '../db/types'
import type { FieldDef } from './settingFields'

/**
 * 设定条目的生命周期（v26）。
 *
 * 长篇写到中期，设定表里一定有一半是「写过了、但这条不算数」的东西：
 * 推翻的旧设定、只在番外用的名字、记着备查的物价。以前它们和「还没用上」混在
 * 同一张自检清单里 —— 三十条「从未引用」里有二十条是作者故意留的，清单就没人看了。
 *
 * 这一层只做一件事：把「算不算数」变成条目自己的一个值，让自检、快筛、
 * 列表淡显读同一个口径。它**不是**旧的 `terms.status`（已登场 / 未登场）：
 * 那个问的是「正文里有没有」，由引用索引现算，绝不手填。
 */

export const LIFECYCLE_VALUES = ['在用', '备查', '废弃'] as const

export const lifecycleOf = (
  row: { lifecycle?: SettingLifecycle | null } | null | undefined,
): SettingLifecycle => (row?.lifecycle === '备查' || row?.lifecycle === '废弃' ? row.lifecycle : '在用')

/** 备查 / 废弃：留档用，不进「未引用 / 未标卷 / 缺定义」这类需要动手的自检 */
export const outOfAudit = (row: { lifecycle?: SettingLifecycle | null } | null | undefined): boolean =>
  lifecycleOf(row) !== '在用'

/** 每栏字段表末尾的那个「设定状态」：字段定义和数据同源，别在两处各写一份选项 */
export function lifecycleField(hint?: string): FieldDef {
  return {
    key: 'lifecycle',
    label: '设定状态',
    type: 'select',
    options: LIFECYCLE_VALUES,
    hint:
      hint ??
      '在用：正常参与自检与正文校验；备查 / 废弃：留档用，不进「未引用 / 未标卷 / 缺定义」清单，列表里淡显。',
  }
}
