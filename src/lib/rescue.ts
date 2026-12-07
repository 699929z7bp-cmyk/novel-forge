/**
 * 未保存正文的救生圈。
 * 场景：切章/关页时这一章已经被另一个标签页改过，直接写会覆盖对方，
 * 不写又丢自己的字。折中：不写库，把本地版本塞进 localStorage，
 * 下次打开这一章时提示「上次没存上，用哪个」。
 * 只存正文文本，不进 IndexedDB，不参与备份（它本来就是临时态）。
 */

const key = (chapterId: number): string => `nf:rescue:${chapterId}`

export interface Rescue {
  content: string
  at: number
  /** unload＝关页/崩溃时同步兜底写的（可自动写回）；conflict＝另一标签页也改过（要问人） */
  reason?: 'unload' | 'conflict'
}

export function readRescue(chapterId: number): Rescue | null {
  try {
    const raw = localStorage.getItem(key(chapterId))
    if (!raw) return null
    const v = JSON.parse(raw) as Rescue
    return typeof v?.content === 'string' ? v : null
  } catch {
    return null
  }
}

export function writeRescue(
  chapterId: number,
  content: string,
  reason: 'unload' | 'conflict' = 'conflict',
): void {
  try {
    localStorage.setItem(key(chapterId), JSON.stringify({ content, at: Date.now(), reason }))
  } catch {
    // 配额满/隐私模式：救不了就算了，不阻断主流程
  }
}

export function clearRescue(chapterId: number): void {
  try {
    localStorage.removeItem(key(chapterId))
  } catch {
    // 同上
  }
}
