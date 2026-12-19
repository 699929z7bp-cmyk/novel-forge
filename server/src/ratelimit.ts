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

/**
 * 网关层通用限流：按「来源 IP + 接口名」分桶。
 * 登录 / 注册 / 找回码这类匿名接口没有 uid 可用，只能按 IP 限；
 * 与 allow() 共用同一套滑动窗口，键空间独立（前缀 g:）。
 */
export function allowGateway(ip: string, fn: string, perMin: number, now = Date.now()): boolean {
  return allow(`g:${ip}:${fn}`, perMin, now)
}

/**
 * 可信反代网段。Caddy 已经用 `header_up X-Forwarded-For {remote_host}` 覆盖入站 XFF，
 * 所以从这些地址来的 XFF 是反代写下的真实客户端 IP，可以拿来分桶。
 * 自托管里 api 只监听 127.0.0.1、容器间走 docker 内网，都落在这里。
 */
const TRUSTED_PROXY = /^(127\.|::1$|::ffff:127\.|10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/i

/**
 * 限流用的来源 IP：只采信「来自可信反代」的 XFF。
 *
 * 为什么不能无脑取 XFF 第一跳：任何绕过 Caddy 直连 api 的人都能伪造一个 XFF，
 * 每换一个假 IP 就换一个新桶，注册 / 登录的 10 次每分钟形同虚设。
 * 用 socket 对端地址兜底后，他从同一个连接换一百个假 XFF 也仍在同一个桶里。
 *
 * 抽成纯函数是为了单测能钉死这条规则，不必真的起一个 server。
 */
export function pickClientIp(socketAddr: string | undefined, xff: string | undefined): string {
  const sock = String(socketAddr ?? '').replace(/^::ffff:/, '')
  const first = typeof xff === 'string' ? xff.split(',')[0].trim() : ''
  if (first && TRUSTED_PROXY.test(sock)) return first
  return sock || 'unknown'
}
