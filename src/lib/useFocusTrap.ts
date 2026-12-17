import { useEffect, type RefObject } from 'react'

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * 模态浮层的键盘边界。
 *
 * 原来三个弹层都做到了「焦点进面板 + Esc 关闭」，但 Tab 到最后一个元素之后会继续
 * 跑到背后的页面上：用户看着弹层还在，焦点已经落到它后面了，回车就点到了看不见的按钮。
 * 这里把 Tab 首尾接成一个环，只在 role="dialog" 的浮层上启用——
 * 下拉菜单不锁焦点（它本来就不是模态的，锁住反而没法 Tab 出去）。
 *
 * 不碰 inert / aria-hidden：只关住键盘，读屏的虚拟光标仍可读页面其它部分，
 * 这是「不假装彻底模态、但键盘不越界」的折中。
 */
export function useFocusTrap(
  active: boolean,
  ref: RefObject<HTMLElement | null>,
  { autofocus = 'first' as 'first' | 'self' | false } = {},
) {
  useEffect(() => {
    if (!active) return
    const root = ref.current
    if (!root) return

    const items = () =>
      Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetWidth > 0 || el.offsetHeight > 0)

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      const list = items()
      if (list.length === 0) {
        e.preventDefault()
        root.focus?.()
        return
      }
      const first = list[0]
      const last = list[list.length - 1]
      const cur = document.activeElement as HTMLElement | null
      if (!cur || !root.contains(cur)) {
        e.preventDefault()
        ;(e.shiftKey ? last : first).focus()
        return
      }
      if (e.shiftKey) {
        if (cur === first || cur === root) {
          e.preventDefault()
          last.focus()
        }
      } else if (cur === last) {
        e.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', onKey)
    let timer = 0
    if (autofocus) {
      timer = window.setTimeout(() => {
        if (root.contains(document.activeElement)) return
        const target =
          autofocus === 'self'
            ? root
            : (root.querySelector<HTMLElement>('[data-autofocus]') ?? items()[0] ?? root)
        target.focus?.()
      }, 0)
    }
    return () => {
      document.removeEventListener('keydown', onKey)
      if (timer) window.clearTimeout(timer)
    }
  }, [active, ref, autofocus])
}
