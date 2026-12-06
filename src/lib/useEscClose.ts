import { useEffect, useRef } from 'react'

/**
 * 弹层的两件小事：Esc 能关，关掉后焦点回到打开它的那个按钮。
 * 不做这两件，键盘用户按完 Esc 就"掉"到页面顶部，得重新 Tab 一遍。
 */
export function useEscClose(open: boolean, onClose: () => void) {
  const opener = useRef<HTMLElement | null>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    if (!open) return
    opener.current = document.activeElement as HTMLElement | null
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      closeRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      // 打开它的按钮可能已经被重渲染换掉了，focus 不上就算了，别抛错
      opener.current?.focus?.()
    }
  }, [open])
}