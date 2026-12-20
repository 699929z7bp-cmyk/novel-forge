/**
 * 同章占用心跳（第 10 批 E-7）。
 *
 * 两个窗口打开同一章，谁在改要看得见 —— 这是「撞稿」唯一的低成本防线。
 * 不用服务器：一本书一章一个 localStorage 键，值是一张 { 用户名: 时间戳 } 的表，
 * 每 10 秒写一次自己，超过 30 秒没写就算走了。窗口之间靠 storage 事件互相通知。
 *
 * 为什么不是 IndexedDB：这是「现在」的状态，不该进备份、不该同步、刷新就该没了。
 */

export const PRESENCE_TTL = 30_000
export const PRESENCE_BEAT = 10_000
const PREFIX = 'nf:editing:'

export function presenceKey(projectId: number, chapterId: number): string {
  return `${PREFIX}${projectId}:${chapterId}`
}

type Table = Record<string, number>

function read(key: string): Table {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return {}
    const v = JSON.parse(raw)
    if (!v || typeof v !== 'object') return {}
    const out: Table = {}
    for (const [k, t] of Object.entries(v)) if (typeof t === 'number' && t > 0) out[k] = t
    return out
  } catch {
    return {}
  }
}

function write(key: string, table: Table): void {
  try {
    if (!Object.keys(table).length) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(table))
  } catch {
    /* 隐私模式下写不进去就算了：这只是提示，不该让正文页报错 */
  }
}

/** 我还在这章：把自己那一格刷成现在 */
export function beat(key: string, user: string, now = Date.now()): void {
  if (!user) return
  const t = read(key)
  t[user] = now
  /* 顺手清掉过期的，省得这张表越积越多人 */
  for (const [k, at] of Object.entries(t)) if (now - at > PRESENCE_TTL * 4) delete t[k]
  write(key, t)
}

/** 别人还在这章：去掉自己、去掉过期的 */
export function othersHere(key: string, me: string, now = Date.now()): string[] {
  const t = read(key)
  return Object.entries(t)
    .filter(([k, at]) => k !== me && now - at <= PRESENCE_TTL)
    .map(([k]) => k)
    .sort()
}

/**
 * 这几章里现在有别人在写的：细纲页批量改之前问一句（2026-12-20 补）。
 * 单章判断用 othersHere；批量要一次扫一串，别在页面里写循环。
 */
export function othersIn(
  projectId: number,
  chapterIds: number[],
  me: string,
  now = Date.now(),
): number[] {
  if (!me) return []
  const hit: number[] = []
  for (const id of chapterIds) {
    if (id && othersHere(presenceKey(projectId, id), me, now).length) hit.push(id)
  }
  return hit
}

/** 我走了：只删自己那一格，别把别人的心跳一起清了 */
export function leave(key: string, user: string): void {
  if (!user) return
  const t = read(key)
  if (!(user in t)) return
  delete t[user]
  write(key, t)
}

/** 全部清掉：切书 / 退出登录时用 */
export function clearAll(projectId: number): void {
  try {
    const prefix = `${PREFIX}${projectId}:`
    const dead: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && k.startsWith(prefix)) dead.push(k)
    }
    for (const k of dead) localStorage.removeItem(k)
  } catch {
    /* 同上 */
  }
}
