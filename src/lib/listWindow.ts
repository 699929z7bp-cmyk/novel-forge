/**
 * 长列表的窗口化 / 分页口径（B6，C-P0-6）。
 *
 * 三件事只在这里算，组件里不再各自拼字符串：
 *   - 首屏挂多少、一次追加多少（列表 40 / 关系 10）
 *   - 「已显示 N / M」「显示 N / 共 M 条」这类跟数字绑定的文案
 *   - 追加时别越过总数
 */

/** 实体列表：首屏 40 张，滚到底再追加 40 */
export const WINDOW_INIT = 40
export const WINDOW_STEP = 40

/** 关系列表：一屏 10 条 */
export const REL_PAGE = 10

/** 追加一屏，但不越过总数（total 为 0 时也返回 0，不返回 step） */
export function nextShown(shown: number, total: number, step = WINDOW_STEP): number {
  const safeTotal = Math.max(0, total)
  const from = Math.max(0, shown)
  if (from >= safeTotal) return safeTotal
  return Math.min(from + Math.max(1, step), safeTotal)
}

/** 还剩多少张没挂上（尾部按钮上的「再显示 N 张」就是它） */
export function remaining(shown: number, total: number): number {
  return Math.max(0, Math.max(0, total) - Math.max(0, shown))
}

/** 列表尾部：「已显示 40 / 60」 */
export function windowLabel(shown: number, total: number): string {
  return `已显示 ${Math.min(Math.max(0, shown), Math.max(0, total))} / ${Math.max(0, total)}`
}

/** 关系区尾部：「显示 10 / 共 20 条」 */
export function pageLabel(shown: number, total: number): string {
  return `显示 ${Math.min(Math.max(0, shown), Math.max(0, total))} / 共 ${Math.max(0, total)} 条`
}
