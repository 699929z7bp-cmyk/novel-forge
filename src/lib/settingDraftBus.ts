/**
 * 「这一条的草稿作废」广播。
 *
 * 为什么需要它：详情面板把改动攒在内存里、350ms 后才落库。只要有人绕过面板直接写库
 * （合并两条、历史回滚、回收站恢复），面板里那份旧草稿就会在下一次 flush 时把刚写进去的
 * 内容整段盖回去 —— 面板看起来「什么都没变」，库里的合并结果却没了，而且不报错。
 *
 * 这里只做一件事：让面板知道「你手上这份草稿已经过期」，自己清空 pending、重读一行。
 * 刻意不放在 zustand 里：它是一次性事件，不是一个状态。
 */

type Handler = () => void

const subs = new Map<string, Set<Handler>>()

const keyOf = (table: string, rowId: number | undefined | null): string => `${table}:${rowId ?? 'new'}`

/** 面板订阅：返回取消订阅函数。rowId 变了会重新订阅 */
export function onDiscardDraft(table: string, rowId: number | undefined | null, fn: Handler): () => void {
  const key = keyOf(table, rowId)
  let set = subs.get(key)
  if (!set) {
    set = new Set()
    subs.set(key, set)
  }
  set.add(fn)
  return () => {
    set?.delete(fn)
    if (set && set.size === 0) subs.delete(key)
  }
}

/** 外部写库后调用：通知面板把草稿丢掉，重新从库里读 */
export function discardDraft(table: string, rowId: number | undefined | null): void {
  const set = subs.get(keyOf(table, rowId))
  if (!set) return
  for (const fn of [...set]) {
    try {
      fn()
    } catch {
      /* 一个订阅者出错不该拖垮其它面板 */
    }
  }
}
