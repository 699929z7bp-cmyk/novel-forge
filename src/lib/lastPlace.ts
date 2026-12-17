/**
 * 「刚才待在哪一页」的一点点记忆。
 *
 * 只服务一个场景：软件内点更新 → 安装器静默换掉文件 → 重新起来，人应该回到更新前那一页。
 * 平常启动仍然从总览开始，不拿这条记忆去猜用户想去哪。
 * 登录页、法务页不记：它们的下一跳本来就是总览，记了反而会把人弹回去。
 */
const KEY = 'nf:where'

const SKIP = new Set(['/login', '/privacy', '/terms'])

/** 只收单段路由（可带 query）：'/'、'/setting?tab=rules' 收；多级、带 #、带空白一律不收 */
const OK = /^\/[a-z]+(\?[^#\s]*)?$/

function clean(path: string): string | null {
  if (!OK.test(path)) return null
  const bare = path.split('?')[0]
  if (SKIP.has(bare)) return null
  return path
}

export function rememberPlace(path: string): void {
  const p = clean(path)
  if (!p) return
  try {
    localStorage.setItem(KEY, p)
  } catch {
    /* 隐私模式存不住就算了：下次回总览，不影响使用 */
  }
}

export function readPlace(): string | null {
  try {
    const v = localStorage.getItem(KEY)
    return v ? clean(v) : null
  } catch {
    return null
  }
}

export function clearPlace(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* 同上：存不住的地方也删不动，忽略 */
  }
}