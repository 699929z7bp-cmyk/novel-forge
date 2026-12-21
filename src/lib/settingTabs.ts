/**
 * 设定类型的唯一真源（U-6）。
 *
 * 放在 lib 里而不是页面里，是为了能写单测：一个 id 打错、两个 id 撞名、
 * 量词漏写，都在 `npm test` 里当场报，而不是等点开那一栏才发现是白屏。
 *
 * 加第 8 个设定类型 = 这里加一行 + SettingPage 的 BUILDERS 加一个 builder，
 * 再也不用到处搜「哪几个 switch 里有七个 case」。
 */

/**
 * 设定类型的唯一真源（U-6）。
 *
 * 加第 8 个设定类型 = 这里加一行 + BUILDERS 加一个 builder，别再到处搜
 * 「哪几个 switch 里有七个 case」。`unit` 是导航上的量词：力量体系数的是等级，
 * 其余是条目 —— 光给个数字会被读成「完成度」。
 */
export const SETTING_TABS = [
  { id: '世界观', table: 'worldDims', unit: '条' },
  { id: '势力', table: 'factions', unit: '条' },
  { id: '金手指', table: 'goldenFingers', unit: '条' },
  { id: '力量体系', table: 'powerSystems', unit: '级' },
  { id: '名词表', table: 'terms', unit: '条' },
  { id: '约束词典', table: 'constraints', unit: '条' },
  { id: '数值表', table: 'numericFacts', unit: '条' },
] as const

export type SettingTab = (typeof SETTING_TABS)[number]['id']

export const TABS: readonly SettingTab[] = SETTING_TABS.map((t) => t.id)

/** 导航上的量词：力量体系是「级」，其余是「条」 */
export const tabUnit = (t: string): string => SETTING_TABS.find((x) => x.id === t)?.unit ?? '条'

/** 表名 → 类型 id（导入 / 回收站要把库表翻成中文栏目时用） */
export const tabOfTable = (table: string): SettingTab | null =>
  SETTING_TABS.find((t) => t.table === table)?.id ?? null

/** 类型 id → 表名（空态引导跳转、取数时用） */
export const tableOfTab = (tab: string): string | null => SETTING_TABS.find((t) => t.id === tab)?.table ?? null
