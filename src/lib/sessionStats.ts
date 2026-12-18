/**
 * 写作会话统计：本轮写了多少字、坐了多久、平均速度。
 *
 * 只在本机内存里算，不落库不上传——这是「这次坐下来的手感」，不是作品数据。
 * 纯函数，方便单测；显示层决定要不要展示。
 */

/** 毫秒 → 人话时长。不足 1 分钟显示「<1 分钟」，不显示 0。 */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 60_000) return '<1 分钟'
  const mins = Math.floor(ms / 60_000)
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (h === 0) return `${m} 分钟`
  return m === 0 ? `${h} 小时` : `${h} 小时 ${m} 分`
}

/** 平均速度：本轮字数 / 分钟。不到 1 分钟按 1 分钟算，避免除出天文数字。 */
export function charsPerMinute(deltaChars: number, elapsedMs: number): number {
  if (deltaChars <= 0) return 0
  const mins = Math.max(1, elapsedMs / 60_000)
  return Math.round(deltaChars / mins)
}
