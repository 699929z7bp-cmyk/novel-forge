/**
 * 随查栏人物卡的可选字段。
 *
 * 类型里早就有 appearance/personality/… 这些字段，但正文侧栏一直只显示名字/定位/欲望/阻碍，
 * 写到「这人穿什么、口头禅是什么」时还得切去设定页。这里把字段收拢成「标签 + 值」，
 * 空的不占位，正文侧栏和单测共用一套口径。
 */
import type { CharacterRow } from '../db/types'

export interface BriefField {
  label: string
  value: string
}

/** 人物卡补充信息：只返回填了的可选字段，顺序固定，空值不占位 */
export function characterBrief(p: Pick<
  CharacterRow,
  'appearance' | 'personality' | 'catchphrase' | 'keepsake' | 'faction' | 'arc' | 'background'
>): BriefField[] {
  const fields: [string, string | undefined][] = [
    ['形象', p.appearance],
    ['性格', p.personality],
    ['口头禅', p.catchphrase],
    ['随身物', p.keepsake],
    ['阵营', p.faction],
    ['弧光', p.arc],
    ['小传', p.background],
  ]
  return fields
    .map(([label, value]) => ({ label, value: (value ?? '').trim() }))
    .filter((f) => f.value.length > 0)
}
