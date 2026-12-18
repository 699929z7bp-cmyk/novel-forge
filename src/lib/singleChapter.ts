/**
 * 单章复制 / 导出的正文文本。
 *
 * 归一化口径和全书导出（lib/export/build.ts 的 chapterLines / buildMd）保持一致：
 * CRLF 统一成 LF、段落去多余空行、行首尾去空格。否则「复制本章」和「导出全书」
 * 粘出来是两种排版，投稿时还得自己再清一遍。
 */
import type { ChapterRow } from '../db/types'

/** 正文段落归一化：和全书导出同一套规则 */
export function normalizeBody(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n\n')
}

/** 复制用：纯正文，不带书名/章标题，方便直接贴进投稿框 */
export function chapterPlainText(chapter: Pick<ChapterRow, 'content'>): string {
  return normalizeBody(chapter.content)
}

/** 导出用：带一个二级章标题，单独成文也能看懂是哪一章 */
export function chapterMd(chapter: Pick<ChapterRow, 'index' | 'title' | 'content'>): string {
  const head = `## 第 ${chapter.index} 章${chapter.title ? '　' + chapter.title : ''}`
  const body = normalizeBody(chapter.content)
  return body ? `${head}\n\n${body}\n` : `${head}\n`
}
