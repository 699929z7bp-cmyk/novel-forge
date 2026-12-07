import { useEffect, useRef, useState, type ReactNode } from 'react'

/**
 * 横向溢出的表格外面套一层：滚不动的那一侧给一道渐隐，说明「右边还有东西」。
 *
 * 为什么不用纯 CSS 的 scroll-shadow（background-attachment: local）：
 * 这种表头和左侧编号列都是 sticky 的，单元格自带底色，会把自己那一块的背景阴影盖掉，
 * 反而只剩中间一小截看得见。所以用一层不跟着滚的遮罩压在上面。
 *
 * 左端不做：左边永远有 sticky 列挡着，遮罩也露不出来。
 */
export function ScrollFade({
  children,
  className,
  hint,
  onScroll,
}: {
  children: ReactNode
  className?: string
  hint?: string
  /** 容器自己在滚的时候回调，细纲表要靠它拿 scrollTop 做窗口化 */
  onScroll?: (el: HTMLDivElement) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const onScrollRef = useRef(onScroll)
  onScrollRef.current = onScroll
  const [more, setMore] = useState(false)
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const read = () => {
      const max = el.scrollWidth - el.clientWidth
      setMore(max > 2 && el.scrollLeft < max - 2)
      // 已经横滑过就说明用户知道右边有列了，小提示到此为止——它一直浮在右下角，
      // 表很长时会压住最后一行的内容。
      setScrolled(el.scrollLeft > 2)
      onScrollRef.current?.(el)
    }
    read()
    el.addEventListener('scroll', read, { passive: true })
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => {
      el.removeEventListener('scroll', read)
      ro.disconnect()
    }
  }, [])

  return (
    <div className="group/fade relative">
      <div ref={ref} className={className}>
        {children}
      </div>
      {more && (
        <>
          <div className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-surface/95 via-surface/60 to-transparent" />
          {hint && (
            <div
              className={`pointer-events-none absolute bottom-2 right-2 rounded-md bg-surface/95 px-1.5 py-0.5 text-[10px] leading-none text-ink-soft/85 shadow-sm ring-1 ring-line/60 transition-opacity duration-200 group-hover/fade:opacity-0 ${scrolled ? "opacity-0" : "opacity-100"}`}
            >
              {hint}
            </div>
          )}
        </>
      )}
    </div>
  )
}
