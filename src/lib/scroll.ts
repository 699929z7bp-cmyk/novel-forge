/**
 * textarea 里把某个字符偏移滚到视口内。
 *
 * 原生 setSelectionRange 不会滚动 textarea，而「scrollHeight × 字符比例」在中文正文里
 * 是错的：段落换行、空行、长段都会让字符位置和像素高度脱节，长章查找跳过去经常差几屏。
 * 这里用一个隐藏的镜像 div 复刻 textarea 的字体/行高/宽度/内边距，量出目标偏移的精确 Y。
 */

interface MirrorStyle {
  font: string
  lineHeight: string
  width: string
  padding: string
  border: string
  letterSpacing: string
  whiteSpace: string
  wordBreak: string
  tabSize: string
  textIndent: string
}

function mirrorCss(el: HTMLTextAreaElement): MirrorStyle {
  const cs = window.getComputedStyle(el)
  return {
    font: cs.font || `${cs.fontSize} ${cs.fontFamily}`,
    lineHeight: cs.lineHeight,
    width: `${el.clientWidth}px`,
    padding: cs.padding,
    border: cs.border,
    letterSpacing: cs.letterSpacing,
    whiteSpace: 'pre-wrap',
    wordBreak: cs.wordBreak,
    tabSize: cs.tabSize,
    textIndent: cs.textIndent,
  }
}

/** 量出 offset 在 textarea 内容里的顶部像素位置（相对内容顶部，不含 padding） */
export function offsetTopInTextarea(el: HTMLTextAreaElement, offset: number): number {
  const at = Math.max(0, Math.min(offset, el.value.length))
  const cs = window.getComputedStyle(el)
  const padTop = Number.parseFloat(cs.paddingTop) || 0
  const padLeft = Number.parseFloat(cs.paddingLeft) || 0

  const mirror = document.createElement('div')
  const s = mirrorCss(el)
  mirror.style.cssText = [
    'position:absolute',
    'left:-10000px',
    'top:0',
    'visibility:hidden',
    'pointer-events:none',
    `font:${s.font}`,
    `line-height:${s.lineHeight}`,
    `width:${s.width}`,
    `padding:${s.padding}`,
    `border:${s.border}`,
    `letter-spacing:${s.letterSpacing}`,
    `white-space:${s.whiteSpace}`,
    `word-break:${s.wordBreak}`,
    `tab-size:${s.tabSize}`,
    `text-indent:${s.textIndent}`,
    'box-sizing:border-box',
  ].join(';')
  // 结尾放一个哨兵，用它的位置当目标行的位置；末尾加换行保证最后一行也有高度
  mirror.textContent = el.value.slice(0, at)
  const mark = document.createElement('span')
  mark.textContent = '\u200b'
  mirror.appendChild(mark)
  mirror.appendChild(document.createTextNode('\n'))
  document.body.appendChild(mirror)
  try {
    const top = mark.offsetTop - padTop
    // 镜像宽度算的是 clientWidth（含 padding）；文字起点与真实 textarea 一致
    void padLeft
    return Number.isFinite(top) ? top : 0
  } finally {
    mirror.remove()
  }
}

/**
 * 把 offset 滚到距离视口顶部约 1/3 处——上面留一点上下文，比贴在顶边更好接着读。
 * 返回最终 scrollTop，方便断言与真机测试。
 */
export function scrollTextareaTo(
  el: HTMLTextAreaElement,
  offset: number,
  anchor = 1 / 3,
): number {
  const top = offsetTopInTextarea(el, offset)
  const max = Math.max(0, el.scrollHeight - el.clientHeight)
  const next = Math.max(0, Math.min(max, top - el.clientHeight * anchor))
  el.scrollTop = next
  return next
}
