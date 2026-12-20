/**
 * 单章复制 / 导出的正文文本。
 *
 * 归一化口径和全书导出（lib/export/build.ts 的 chapterLines / buildMd）保持一致：
 * CRLF 统一成 LF、段落去多余空行、行尾去空格。否则「复制本章」和「导出全书」
 * 粘出来是两种排版，投稿时还得自己再清一遍。
 */
import type { ChapterRow } from '../db/types'
import { countWords, countWordsNoPunct } from './rules'

/**
 * 段首缩进怎么处理：
 * - strip：全去掉（老行为，投稿框自己会缩进时用这个）
 * - keep：作者手打的全角空格原样留着
 * - pad2：去掉原缩进，每段统一补两个全角空格
 *
 * 老代码用 `line.trim()`，而 JS 的 `\s` 包含 U+3000，等于把作者手打的
 * 中文段首缩进一起吃了 —— 这是「导出后每段都顶格」的根因。
 */
export type IndentMode = 'strip' | 'keep' | 'pad2'

const FULL = '\u3000'
/** 只把行首的全角空格当缩进，半角空格和制表符仍然算噪音 */
const LEAD = /^\u3000*/

/** 正文段落归一化：和全书导出同一套规则 */
export function normalizeBody(text: string, indent: IndentMode = 'strip'): string {
  return text
    .replace(/\r\n/g, '\n')
    .split(/\n+/)
    .map((line) => {
      const lead = (line.match(LEAD) ?? [''])[0]
      const body = line.slice(lead.length).replace(/^[ \t]+/, '').trimEnd()
      if (!body) return ''
      if (indent === 'keep') return lead + body
      if (indent === 'pad2') return FULL + FULL + body
      return body
    })
    .filter(Boolean)
    .join('\n\n')
}

export interface TextOptions {
  indent?: IndentMode
}

/** 复制用：纯正文，不带书名/章标题，方便直接贴进投稿框 */
export function chapterPlainText(chapter: Pick<ChapterRow, 'content'>, opts: TextOptions = {}): string {
  return normalizeBody(chapter.content, opts.indent ?? 'strip')
}

export interface ChapterMdOptions extends TextOptions {
  /**
   * 末尾附一行字数口径。
   * 投稿方各算各的，作者被问「你到底多少字」时，文件里直接有答案。
   * 只给单章导出用，全书导出保持原样（历史导出结果不该因此变化）。
   */
  tally?: boolean
}

/** 导出用：带一个二级章标题，单独成文也能看懂是哪一章 */
export function chapterMd(
  chapter: Pick<ChapterRow, 'index' | 'title' | 'content'>,
  opts: ChapterMdOptions = {},
): string {
  const head = `## 第 ${chapter.index} 章${chapter.title ? '　' + chapter.title : ''}`
  const body = normalizeBody(chapter.content, opts.indent ?? 'strip')
  const lines = body ? [head, '', body, ''] : [head, '']
  if (opts.tally) {
    lines.push('---')
    lines.push(`含标点 ${countWords(body).toLocaleString()} 字｜不含标点 ${countWordsNoPunct(body).toLocaleString()} 字`)
    lines.push('')
  }
  return lines.join('\n')
}
