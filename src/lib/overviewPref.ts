/**
 * 总览首页可定制偏好（纯函数 + 注册表）
 *
 * 三个维度：密度（舒适 / 紧凑）、卡片显隐、卡片排序；
 * 另有「分区折叠」——首屏只展开「今天」，其余三区默认收起，偏好持久化。
 */

export type Density = 'comfortable' | 'compact'
/** 第22项：四个可折叠区 */
export type OverviewSection = 'writing' | 'structure' | 'ops'

export interface OverviewPref {
  density: Density
  /** 被隐藏的卡片 key 列表 */
  hidden: string[]
  /** 卡片自定义顺序（注册表 key 列表）；空数组表示按默认顺序 */
  order: string[]
  /** 第22项：折叠起来的区（'writing' 默认展开，structure / ops 默认收起） */
  collapsed: OverviewSection[]
}

// 写作区默认展开：打开就要看见「今天该干什么」；结构 / 运营区仍默认收起
export const DEFAULT_PREF: OverviewPref = { density: 'comfortable', hidden: [], order: [], collapsed: ['structure', 'ops'] }

export function toggleSection(collapsed: OverviewSection[], key: OverviewSection): OverviewSection[] {
  return collapsed.includes(key) ? collapsed.filter((k) => k !== key) : [...collapsed, key]
}
export function isCollapsed(collapsed: OverviewSection[], key: OverviewSection): boolean {
  return collapsed.includes(key)
}

export interface OverviewCard {
  key: string
  title: string
}

/** 可隐藏的非核心卡片；起步三步、流水线、统计、创作总览、下一步属核心，不进表 */
export const HIDEABLE_CARDS: OverviewCard[] = [
  { key: 'pipeline', title: '写作流水线' },
  { key: 'milestones', title: '写作里程碑' },
  { key: 'checkin', title: '打卡日历' },
  { key: 'ai', title: 'AI 辅助' },
  { key: 'characters', title: '人物谱系' },
  { key: 'foreshadows', title: '伏笔待回收' },
  { key: 'timeline', title: '架空年表' },
  { key: 'settings', title: '设定完备度' },
  { key: 'recent', title: '最近动过' },
  { key: 'health', title: '数据健康' },
  { key: 'revision', title: '修订清单' },
  { key: 'schedule', title: '连载排期' },
  { key: 'audience', title: '连载表现' },
]

export function isHidden(hidden: string[], key: string): boolean {
  return hidden.includes(key)
}

/** 切换一张卡的显隐：已隐藏则移除，未隐藏则追加；返回新数组，不改原数组 */
export function toggleHidden(hidden: string[], key: string): string[] {
  return hidden.includes(key) ? hidden.filter((k) => k !== key) : [...hidden, key]
}

/**
 * 按偏好顺序排注册表卡片：order 里出现的注册表项在前（按 order 次序），
 * 其余按注册表默认顺序追加。order 里的游离 key（已被移除等）忽略。
 */
export function orderedKeys(registry: OverviewCard[], order: string[]): string[] {
  const regKeys = registry.map((c) => c.key)
  const inOrder = order.filter((k) => regKeys.includes(k))
  const rest = regKeys.filter((k) => !inOrder.includes(k))
  return [...inOrder, ...rest]
}

/**
 * 把 dragKey 移到 overKey 之前；返回新数组，不改原数组。
 * overKey 不在数组里时追加到末尾。
 */
export function reorderKeys(order: string[], dragKey: string, overKey: string): string[] {
  if (dragKey === overKey) return order
  const next = order.filter((k) => k !== dragKey)
  const at = next.indexOf(overKey)
  if (at === -1) return [...next, dragKey]
  next.splice(at, 0, dragKey)
  return next
}
