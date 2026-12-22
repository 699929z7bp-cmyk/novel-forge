import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

const cls = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' ')

type Mode = 'center' | 'top' | 'left'

/**
 * 弹层：遮罩 + 一块面板，内容怎么排不管，只负责「从哪儿来、怎么关」。
 *
 * 全站原来有五种写法：命令面板（自带 backdrop-blur 的 fixed）、速查（.scrim）、
 * 导入确认（grid place-items-center，点外面不关）、导航抽屉（左侧 aside）、
 * 正文页两个浮层（各自 stopPropagation）。行为细节各不相同：
 * 有的 Esc 能关有的不能，有的点遮罩关有的不关，有的锁了背后滚动有的没锁。
 * 收成一处之后，这四件事只有一套答案。
 */
const SHELL: Record<Mode, string> = {
  center: 'items-center justify-center p-4',
  top: 'items-start justify-center px-4 pt-[11vh]',
  left: 'items-stretch justify-start',
}

/** 进场方向：只走 8–16px，不缩放、不弹跳，纸面上不适合花活 */
const ENTER: Record<Mode, string> = {
  center: 'dlg-pop',
  top: 'dlg-drop',
  left: 'dlg-slide',
}

export function Dialog({
  onClose,
  children,
  mode = 'center',
  panelClassName,
  label,
  dismissOnScrim = true,
  scrimClassName,
}: {
  onClose: () => void
  children: ReactNode
  mode?: Mode
  panelClassName?: string
  /** 给读屏和 aria-label 用，写「这份弹层是干什么的」 */
  label: string
  /** 会丢数据的确认框传 false：必须点按钮，擦边点到遮罩不算数 */
  dismissOnScrim?: boolean
  scrimClassName?: string
}) {
  const panel = useRef<HTMLDivElement>(null)

  // 锁住背后的滚动：滚轮一偏，纸面就在弹层底下乱跑
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    // 打开时焦点必须进面板：否则读屏还在念背后的页面，Tab 也会先跳到弹层外的控件
    const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const el = panel.current
    const auto = el?.querySelector<HTMLElement>('[autofocus]')
    ;(auto ?? el)?.focus({ preventScroll: true })
    return () => {
      document.body.style.overflow = prev
      // 关掉后把焦点还给打开它的按钮，键盘用户不至于迷路
      if (prevFocus?.isConnected) prevFocus.focus({ preventScroll: true })
    }
  }, [])

  // Tab 只在面板内循环；弹层外面还有一整页控件，不该被键盘走进去
  useEffect(() => {
    const el = panel.current
    if (!el) return
    const focusables = () =>
      Array.from(
        el.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((x) => x.offsetParent !== null)
    const onTab = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      const list = focusables()
      if (!list.length) {
        e.preventDefault()
        el.focus()
        return
      }
      const first = list[0]
      const last = list[list.length - 1]
      const cur = document.activeElement
      if (e.shiftKey && (cur === first || !el.contains(cur))) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && (cur === last || !el.contains(cur))) {
        e.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onTab)
    return () => window.removeEventListener('keydown', onTab)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    const onDown = (e: PointerEvent) => {
      if (!panel.current || panel.current.contains(e.target as Node)) return
      if (dismissOnScrim) onClose()
    }
    window.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onDown)
    }
  }, [onClose, dismissOnScrim])

  // 一律挂到 body：弹层落在带 transform / filter / backdrop-blur 的祖先里时，
  // `fixed` 会退化成「相对那个祖先定位」，面板被顶到视口外（B10 实测 y=-283）。
  return createPortal(
    <div className={cls('scrim fixed inset-0 z-50 flex', SHELL[mode], scrimClassName)}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className={cls('outline-none', ENTER[mode], panelClassName)}
      >
        {children}
      </div>
    </div>,
    document.body,
  )
}