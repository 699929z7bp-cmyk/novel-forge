/**
 * 「现在存一下」的通道。
 * Layout 的 Ctrl+S 不该自己宣布「已保存」——它不知道当前页有没有编辑器、写没写进去。
 * 编辑器把 flush 注册到这里，快捷键只负责把结果翻译成一句人话。
 */

export type SaveOutcome =
  | { status: 'saved'; at: number }
  /** 没有需要写的东西：没改动，或者这一章已经不在了。snapshotted=真留了一个存档点 */
  | { status: 'clean'; snapshotted?: boolean }
  /** 库里这一行被别人改过，没有覆盖 */
  | { status: 'conflict'; at: number }
  | { status: 'failed'; message: string }

type SaveHandler = () => Promise<SaveOutcome>

let handler: SaveHandler | null = null

/** 页面里注册一个「立刻落盘」；返回注销函数。一页只有一个编辑器，所以只认最后一个 */
export function registerSaveHandler(h: SaveHandler): () => void {
  handler = h
  return () => {
    if (handler === h) handler = null
  }
}

/** 当前页没注册保存器时返回 null —— 调用方据此别说「已保存」 */
export async function requestSave(): Promise<SaveOutcome | null> {
  if (!handler) return null
  try {
    return await handler()
  } catch (e) {
    return { status: 'failed', message: e instanceof Error ? e.message : '保存时出错' }
  }
}