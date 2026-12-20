/**
 * 正文底纹的区间切分。
 *
 * 为什么不用「字符偏移 → 像素矩形」硬算：中文换行、标点挤压、letter-spacing
 * 会让手算的矩形和真实排版差一两个像素。这里的做法是让底纹层**渲染同一份文本**
 * （同样的字号、行高、宽度、字体），浏览器自己换行，底纹就天然贴在字下面。
 * 这个文件只负责把「一串区间」压成「不含重叠的若干段」，交给渲染层逐个包 span。
 *
 * 重叠规则：先来的先占位，后来的只补没被占的部分 —— 批注与命中词撞在一起时，
 * 底纹不会叠成一块脏色，也不会重复渲染同一段文字。
 */

export type MarkTone = 'ann' | 'ann-drift' | 'find' | 'speak'

export interface Band {
  start: number
  end: number
  tone: MarkTone
  /** 给上层做 key / 定位用，一般放批注 id */
  key?: string
}

export interface Seg {
  text: string
  tone: MarkTone | null
  key?: string
  start: number
}

/**
 * 把 text 按 bands 切成首尾相接的段。区间超出文本、倒序、重叠都会被夹到合法范围。
 * 返回值拼起来必定等于原文本（长度与内容都不变），这是底纹与正文不错位的底线。
 */
export function segmentText(text: string, bands: Band[]): Seg[] {
  const len = text.length
  if (!len) return []
  const clean = bands
    .map((b) => ({
      ...b,
      start: Math.max(0, Math.min(b.start, len)),
      end: Math.max(0, Math.min(b.end, len)),
    }))
    .filter((b) => b.end > b.start)
    .sort((a, b) => a.start - b.start || b.end - a.end)

  const out: Seg[] = []
  let pos = 0
  for (const b of clean) {
    const s = Math.max(b.start, pos)
    if (b.end <= s) continue
    if (s > pos) out.push({ text: text.slice(pos, s), tone: null, start: pos })
    out.push({ text: text.slice(s, b.end), tone: b.tone, key: b.key, start: s })
    pos = b.end
  }
  if (pos < len) out.push({ text: text.slice(pos), tone: null, start: pos })
  return out
}

/** 拼回去必须一字不差：单测与 e2e 都靠这条兜底 */
export function segsText(segs: Seg[]): string {
  return segs.map((s) => s.text).join('')
}

/** 光标落在哪个区间里（点「批注」时决定要不要直接滚到那一条） */
export function bandAt(bands: Band[], offset: number): Band | null {
  let hit: Band | null = null
  for (const b of bands) {
    if (offset >= b.start && offset <= b.end) {
      // 重叠时取更靠后的（更贴光标）
      if (!hit || b.start >= hit.start) hit = b
    }
  }
  return hit
}
