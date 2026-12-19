import { CloudError, getBaseUrl, isCustomBase, isMissingFunction, rpc } from './cloud'
import { readSettings } from './sync'

/**
 * 云端网关体检。
 *
 * 默认网关是写死的一个云开发环境地址：它停服、欠费或网络断了，桌面版连登录门都进不去。
 * 这一层只回答一个问题：「现在还能不能连上服务器」，好让界面给出明确说法和逃生路径，
 * 而不是甩一句 Failed to fetch 让作者猜。
 */
export interface CloudHealth {
  base: string
  custom: boolean
  /** true = 服务器有回应（哪怕回的是 401）；false = 请求根本没到服务器 */
  reachable: boolean
  checkedAt: number
  latencyMs: number
  /** 人话原因，直接显示给作者 */
  reason: string
  signed: boolean
}

/**
 * nf_me 是白名单里最轻的函数，不需要参数。
 * 没登录时它返回 401 —— 但 401 恰好说明网关是通的，账号问题不等于服务器挂了。
 * 只有 status 0（请求在到达函数前就失败：断网、跨域被拦、桌面命令异常）才算不可达。
 */
export async function probeCloud(): Promise<CloudHealth> {
  const base = getBaseUrl()
  const custom = isCustomBase()
  const token = readSettings()?.token
  const started = Date.now()
  const meta = { base, custom, checkedAt: started, signed: !!token }
  try {
    await rpc<unknown>('nf_me', {}, token)
    return { ...meta, reachable: true, latencyMs: Date.now() - started, reason: '服务器可达，账号正常' }
  } catch (e) {
    const status = e instanceof CloudError ? e.status : 0
    const reachable = status !== 0
    const reason = !reachable
      ? '连不上服务器：可能是本机没网，也可能是云端服务暂时不可用'
      : isMissingFunction(e)
        ? '服务器可达，但云端还没更新到最新版，部分功能暂时用不了；稿子仍在本机'
        : status === 401
          ? '服务器有回应，但登录状态需要重新确认；稿子仍在本机'
          : `服务器有回应（HTTP ${status}），稍后再试；稿子仍在本机`
    return { ...meta, reachable, latencyMs: Date.now() - started, reason }
  }
}

/** 只取主机部分给界面显示，不把完整网关地址铺在同步页上 */
export function hostOf(base: string): string {
  try {
    return new URL(base).host
  } catch {
    return base
  }
}
