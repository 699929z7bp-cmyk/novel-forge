/**
 * 内联批注的定位校验。批注只存偏移 + 选区原文；正文改动后偏移会漂移，
 * 回跳前先比对当前正文该区间还是不是当初那段文字，对不上就标「锚点已漂移」。
 */
export interface AnnotationAnchor {
  start: number
  end: number
  anchor: string
}

/** 当前正文在原偏移区间内的文字，是否还等于批注记下的锚点原文 */
export function anchorAlive(content: string, ann: AnnotationAnchor): boolean {
  return content.slice(ann.start, ann.end) === ann.anchor
}

/**
 * 锚点漂移时兜底：在正文里重新找一次这段锚点原文，返回命中区间；找不到返回 null。
 * 只用于回跳定位，不改批注数据。
 */
export function relocateAnchor(content: string, anchor: string): { start: number; end: number } | null {
  if (!anchor) return null
  const i = content.indexOf(anchor)
  return i >= 0 ? { start: i, end: i + anchor.length } : null
}