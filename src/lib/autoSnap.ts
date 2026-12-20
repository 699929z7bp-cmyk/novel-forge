/**
 * 定时自动快照的判定（第 8 批 8-3）。
 *
 * 只做一个判断：距上次留版够不够久。抽成纯函数是因为这里最容易出的错
 * 是「刚打开一章就立刻存一版空的」和「同一分钟连存十几版」，
 * 这两种都能用两个数字测出来，不必真等十分钟。
 */
export const AUTO_SNAP_GAP = 10 * 60 * 1000

/** lastAt 是「上一次留版/开始计时」的时刻；gap 允许被偏好覆盖（测试与将来的设置项） */
export function shouldAutoSnap(now: number, lastAt: number, gap = AUTO_SNAP_GAP): boolean {
  if (!Number.isFinite(lastAt) || lastAt <= 0) return false
  if (!Number.isFinite(now) || now <= 0) return false
  return now - lastAt >= Math.max(1000, gap)
}
