/**
 * 章节状态机的唯一口径（P2-5）。
 *
 * 五态：规划 / 待写 / 写作中 / 已定稿 / 已发布（另有旧别名 todo=draft 待写）。
 * 兼容红线（不迁移旧库、不改 seed、不改历史备份与 e2e 注入）：
 *  - 旧值 'draft' 保留为合法值，语义 = 待写；新值 'todo' 是它的同义写法；
 *  - 旧值 'done' 保留，语义 = 已定稿；
 *  - 'published'（已发布）在「是否完成」上和 done 等价，只是多了「已发布」这一进度信息。
 *
 * 所有「算不算定稿」的判断一律走 isDone()，不许再散落 status === 'done'——
 * 否则已发布的章会被导出/统计/门禁漏掉。
 */
import type { ChapterStatus } from '../db/types'

export type { ChapterStatus }

const ALL: ChapterStatus[] = ['planning', 'draft', 'todo', 'writing', 'done', 'published']

/** 旧值 / 任意脏值 → 合法状态；'draft' 原样保留（向后兼容），其余非法归 'draft' */
export function normalizeStatus(v: unknown): ChapterStatus {
  return typeof v === 'string' && (ALL as string[]).includes(v) ? (v as ChapterStatus) : 'draft'
}

/** 是否算「已完成」：已定稿 / 已发布都算。所有完成口径的唯一入口。 */
export function isDone(s: ChapterStatus | string | null | undefined): boolean {
  return s === 'done' || s === 'published'
}

/** 是否「已经动过笔」：写作中 / 已定稿 / 已发布 */
export function isStarted(s: ChapterStatus | string | null | undefined): boolean {
  return s === 'writing' || isDone(s)
}

/** 是否「还没写」：规划 / 待写（draft 与 todo 同义） */
export function isPending(s: ChapterStatus | string | null | undefined): boolean {
  return !isStarted(s)
}

/** 状态中文名，UI 徽章 / 导出表都用这一个 */
export function statusLabel(s: ChapterStatus | string | null | undefined): string {
  switch (s) {
    case 'planning': return '规划'
    case 'todo':
    case 'draft': return '待写'
    case 'writing': return '写作中'
    case 'done': return '已定稿'
    case 'published': return '已发布'
    default: return '待写'
  }
}

/** 二态切换按钮的兼容行为：已完成 → 待写，否则 → 已定稿 */
export function cycleStatus(s: ChapterStatus | string | null | undefined): ChapterStatus {
  return isDone(s) ? 'draft' : 'done'
}

/**
 * 正文首次落笔后的状态联动：规划/待写 → 写作中；已经在写或已完成的不动（不覆盖作者手动设的状态）。
 * 只在「确实写进了正文内容」时调用，空内容/仅改标题不算。
 */
export function statusAfterWrite(s: ChapterStatus | string | null | undefined): ChapterStatus {
  return isPending(s) ? 'writing' : normalizeStatus(s)
}

/**
 * 运营排期勾「已发布」后的状态联动：置为已发布。
 * 只有勾上时才联动；取消勾选不回退——发布是既成事实，别让误取消把状态打回去。
 */
export function statusAfterPublish(_s: ChapterStatus | string | null | undefined): ChapterStatus {
  return 'published'
}

/** UI 可选的全部状态（含中文名），给下拉用 */
export const STATUS_OPTIONS: { value: ChapterStatus; label: string }[] = [
  { value: 'planning', label: '规划' },
  { value: 'draft', label: '待写' },
  { value: 'writing', label: '写作中' },
  { value: 'done', label: '已定稿' },
  { value: 'published', label: '已发布' },
]
