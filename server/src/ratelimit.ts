/* 极简滑动窗口限流：单进程内存，够自建服务用；多实例要换 Redis，但先别过度设计。
   目的只有一个——别让一个客户端把库刷爆，或者被当成压测入口。 */
const HITS = new Map<string, number[]>()

/** 返回 true 表示放行；false 表示这一分钟额度已用完 */
export function allow(key: string, perMin: number, now = Date.now()): boolean {
  const win = (HITS.get(key) ?? []).filter((t) => now - t < 60_000)
  if (win.length >= perMin) {
    HITS.set(key, win)
    return false
  }
  win.push(now)
  HITS.set(key, win)
  // 键只增不减会慢慢吃内存：顺手把整分钟没动静的清掉
  if (HITS.size > 5000) {
    for (const [k, v] of HITS) {
      const last = v[v.length - 1] ?? 0
      if (now - last >= 60_000) HITS.delete(k)
    }
  }
  return true
}

/** 测试用：清空计数 */
export function reset(): void {
  HITS.clear()
}
