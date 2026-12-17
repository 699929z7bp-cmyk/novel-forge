/**
 * 最近错误的小仓库。只为一件事：用户报问题的时候，能一次性把
 * 「版本 / 构建 / 服务器 / 浏览器 / 最近错误」复制给支持人员，而不是来回问。
 *
 * 只留最近 5 条、只在本机内存 + localStorage 里，不上报、不外发。
 * 明确不记书稿内容：这里只收 message 与堆栈首行。
 */

export interface ErrorNote {
  at: number
  message: string
  where: string
}

const KEY = 'nf:error-log'
const MAX = 5

let buf: ErrorNote[] = load()

function load(): ErrorNote[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const arr = JSON.parse(raw)
    return Array.isArray(arr) ? arr.slice(0, MAX) : []
  } catch {
    return []
  }
}

function persist(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(buf))
  } catch {
    /* 隐私模式写不进去：内存里还有一份，够这一次用 */
  }
}

/** 记一条错误；同一条 message 连续出现只留最新一次，免得刷屏把有用的挤掉 */
export function noteError(error: unknown, where = 'runtime'): void {
  const message = error instanceof Error ? error.message : String(error ?? '未知错误')
  const line = message.split('\n')[0].slice(0, 300)
  if (buf[0]?.message === line) return
  buf = [{ at: Date.now(), message: line, where }, ...buf].slice(0, MAX)
  persist()
}

export function recentErrors(): ErrorNote[] {
  return buf
}

export function clearErrors(): void {
  buf = []
  persist()
}

/** 装一次全局兜底：未捕获异常与未处理的 Promise 都收进来 */
export function installErrorRecorder(): void {
  if (typeof window === 'undefined') return
  window.addEventListener('error', (e) => {
    noteError(e.error ?? e.message, 'window.error')
  })
  window.addEventListener('unhandledrejection', (e) => {
    noteError(e.reason, 'unhandledrejection')
  })
}
