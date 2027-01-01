import type { SyncPhase } from './autosync'

/**
 * 顶栏那枚云端状态：先回答「我的字在不在云上」，再回答「有几条没推上去」。
 *
 * 只在真的能确认时说自己「已上云」：
 *  - 没登录 / 令牌过期 → 未连接 / 登录失效
 *  - 正在对齐、没有网络、这一轮失败 → 同步中 / 离线 / 同步失败
 *  - 有 outbox 积压 → N 条待推
 *  - 队列清空且上一轮成功 → 已上云
 *
 * 单机写作时它是「本机」，不吓人；多设备时它是唯一能提前发现「稿没上去」的地方。
 */
export type CloudTone = 'ok' | 'warn' | 'muted' | 'busy'

export interface CloudStatus {
  /** 桌面宽度用的完整说法 */
  text: string
  /** 顶栏只留一句时的短说法：两三个字，别把页面名挤没 */
  short: string
  /** 悬停解释：为什么是这个状态、点开能做什么 */
  title: string
  tone: CloudTone
}

export function cloudStatus(input: {
  phase: SyncPhase
  error?: string
  /** null = 还没数出来，不要急着说「已上云」 */
  pending: number | null
  online?: boolean
}): CloudStatus {
  const { phase, error } = input
  const pending = input.pending
  const n = pending ?? 0

  // 没登录 / 令牌过期合成一条：顶栏只在登录后才存在，所以这里基本永远是「登录失效」；
  // 「本机」这个词留给账号区与台账里的人名，别让同一个词在顶栏指两件事。
  if (phase === 'off') {
    return {
      text: error ? '登录失效' : '未连接',
      short: error ? '登录失效' : '未连接',
      title: error
        ? `${error}。改动仍在本机，重新登录后会自动补推；点开去同步页`
        : '还没连上云端，写下的内容只在这台设备；点开去登录或查看同步',
      tone: 'warn',
    }
  }

  if (phase === 'syncing') {
    return {
      text: '同步中',
      short: '同步中',
      title: '正在跟云端对齐，稍等；点开看同步明细',
      tone: 'busy',
    }
  }

  if (phase === 'offline' || input.online === false) {
    return {
      text: n > 0 ? `离线 · ${n} 条待推` : '离线',
      short: n > 0 ? `离线 ${n}` : '离线',
      title:
        n > 0
          ? `没有网络，${n} 条改动先攒在本机，联网后自动补上；点开看是哪些`
          : '没有网络，改动先攒在本机，联网后自动补上',
      tone: 'warn',
    }
  }

  if (error) {
    return {
      // 文案与 UI / 测试 / 文档统一叫「同步失败」：用户看得懂，不用猜「待重试」是谁在等
      text: '同步失败',
      short: '同步失败',
      title: `${error}；改动仍在本机队列，没丢。点开看明细`,
      tone: 'warn',
    }
  }

  if (pending == null) {
    return {
      text: '核对中',
      short: '核对中',
      title: '正在数本机还有多少条没推上去',
      tone: 'muted',
    }
  }

  if (pending > 0) {
    return {
      text: `${pending} 条待推`,
      short: `${pending} 待推`,
      title: `还有 ${pending} 条改动没推上去；点开看是哪些表、哪些章节`,
      tone: 'warn',
    }
  }

  return {
    text: '已上云',
    short: '已上云',
    title: '本机改动都已推到云端；点开看同步明细',
    tone: 'ok',
  }
}