/**
 * 关页/切走的兜底落盘。
 * 自动保存是 20ms 防抖（ManuscriptPage 里 setTimeout(flush, 20)），正常使用不会丢字；
 * 但用户「打完最后一个字直接关标签」时那 20ms 的窗口仍可能丢。Dexie 的写是异步的，beforeunload 里只能尽力而为，
 * 所以用 pagehide + visibilitychange 两个更早的时机去 flush。
 */

/** 兜底落盘的函数：返回值不关心，只要求它自己把字写进去（比如返回保存结果） */
type Flusher = () => unknown

const flushers = new Set<Flusher>()

/** 页面里注册一个「立刻落盘」的函数；返回注销函数 */
export function registerFlusher(f: Flusher): () => void {
  flushers.add(f)
  return () => flushers.delete(f)
}

export async function flushAllWrites(): Promise<void> {
  await Promise.all(
    [...flushers].map(async (f) => {
      try {
        await f()
      } catch {
        // 兜底路径不抛：抛了也没有地方展示
      }
    }),
  )
}

let installed = false

/** main.tsx 启动时调一次；重复调用无副作用 */
export function installFlushHooks(): void {
  if (installed || typeof window === 'undefined') return
  installed = true
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flushAllWrites()
  })
  window.addEventListener('pagehide', () => void flushAllWrites())
}
