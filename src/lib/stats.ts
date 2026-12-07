import { countWords } from './rules'

/**
 * 「这本书多少字」的唯一口径：正文去掉全部空白后的字符数。
 * 项目库卡片、总览统计都从这里取，别再各写一遍 reduce —— 口径一改只需改这里。
 */
export function wordsOf(chapters: ReadonlyArray<{ content?: string }>): number {
  let n = 0
  for (const c of chapters) n += countWords(c.content)
  return n
}

/** 按项目分组的字数：项目库用它填每本书的进度，和总览同一口径 */
export function wordsByProject(chapters: ReadonlyArray<{ projectId: number; content?: string }>): Map<number, number> {
  const map = new Map<number, number>()
  for (const c of chapters) map.set(c.projectId, (map.get(c.projectId) ?? 0) + countWords(c.content))
  return map
}
