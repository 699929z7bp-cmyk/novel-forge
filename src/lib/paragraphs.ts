/**
 * 段落级派生层（V3 的「够用版」）。
 *
 * 为什么不做「段落独立存储 + 段落 id + 版本」：
 * 正文在作家心智里就是「一大篇文章」，一次 Ctrl+A 粘贴、一次全文替换、一次撤销，
 * 都应该作用在同一个整体上。把段落拆成行存，复制粘贴、撤销栈、替换、批注锚点
 * 这四条链路都要重写，而收益是「段落折叠/拖拽」——那属于结构编辑器，不是写作工具。
 *
 * 这里给的是「按需派生」：不落库，任何时候都能从 content 现算，
 * 段落级锚点用「第几段 + 段内第几个字」表达，正文变长变短都不会整体错位。
 */

export interface Paragraph {
  /** 0 起的段号 */
  index: number
  /** 在整篇里的起始偏移（含） */
  start: number
  /** 在整篇里的结束偏移（不含） */
  end: number
  text: string
}

const isBlank = (s: string) => !s.trim()

/**
 * 切段：空行（含纯空白行）分段，段内保留原有换行（一章里的小段落常常是单换行）。
 * 行尾的 \r 一并吃掉，Windows 上编辑过的稿子不会多出一个字符。
 */
export function splitParagraphs(content: string): Paragraph[] {
  const text = (content ?? '').replace(/\r\n?/g, '\n')
  const out: Paragraph[] = []
  let start = 0
  let index = 0
  const push = (end: number) => {
    const raw = text.slice(start, end)
    if (isBlank(raw)) return
    out.push({ index: index++, start, end, text: raw })
  }
  let i = 0
  while (i < text.length) {
    if (text[i] === '\n' && text[i + 1] === '\n') {
      push(i)
      // 连续空行全部算分隔
      let j = i
      while (j < text.length && text[j] === '\n') j++
      start = j
      i = j
      continue
    }
    i++
  }
  push(text.length)
  return out
}

/** 某个绝对偏移落在第几段（越界夹到首/末段） */
export function paragraphAt(paras: ReadonlyArray<Paragraph>, offset: number): Paragraph | null {
  if (!paras.length) return null
  for (const p of paras) {
    if (offset <= p.end) return p
  }
  return paras[paras.length - 1]
}

export interface Anchor {
  p: number
  d: number
}

/** 绝对偏移 → 段落锚点（第 p 段、段内第 d 个字） */
export function anchorOf(paras: ReadonlyArray<Paragraph>, offset: number): Anchor {
  const p = paragraphAt(paras, offset)
  if (!p) return { p: 0, d: 0 }
  return { p: p.index, d: Math.max(0, Math.min(p.end - p.start, offset - p.start)) }
}

/** 段落锚点 → 绝对偏移；段落变短了就夹到段尾，不会指到下一段去 */
export function offsetOf(paras: ReadonlyArray<Paragraph>, anchor: Anchor): number {
  if (!paras.length) return 0
  const p = paras.find((x) => x.index === anchor.p) ?? paras[paras.length - 1]
  return p.start + Math.max(0, Math.min(p.end - p.start, anchor.d))
}

/** 段落数：状态栏/自检用它，不必自己数 */
export function paragraphCount(content: string): number {
  return splitParagraphs(content).length
}
