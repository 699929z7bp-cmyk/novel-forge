import { useCallback, useEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import { useFocusTrap } from '../lib/useFocusTrap'

const cls = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' ')

/**
 * 浮层：一个触发器 + 一块纸面面板。
 *
 * 之前主题菜单、导出菜单、选人物下拉各写一套关闭逻辑（一个监听 document 的 mousedown，
 * 一个铺一层全屏透明按钮，一个用 useEscClose），行为细节还不一样：点外面、按 Esc、
 * 点触发器本身，三种入口得都能关。这里收成一处。
 *
 * 关闭走 pointerdown 而不是 click：行内编辑里 click 常被业务抢走，pointerdown 不会。
 */
export function Popover({
  trigger,
  children,
  align = 'left',
  panelClassName,
  panelRole = 'dialog',
  label,
  offset = 'mt-1',
  defaultOpen = false,
  menuNav = false,
  onClose,
}: {
  trigger: (state: { open: boolean; toggle: () => void }) => ReactNode
  children: (close: () => void) => ReactNode
  /** 面板贴哪一侧：靠右的按钮用 right，免得面板被挤出屏幕 */
  align?: 'left' | 'right'
  panelClassName?: string
  panelRole?: 'menu' | 'dialog' | 'group' | 'listbox'
  label?: string
  offset?: string
  /** 首次挂载就展开（用于「第一次进来自动弹一次」的引导态） */
  defaultOpen?: boolean
  /**
   * 菜单键盘导航：打开即聚焦第一项，↑ ↓ Home End 在项间走。
   * 只给 role=menu 的真菜单开；导出、主题这类「点一下就关」的浮层不开，
   * 免得没有角色的容器里到处乱跳。
   */
  menuNav?: boolean
  /** 每次关掉时回调：不管是点外面、按 Esc 还是点触发器 */
  onClose?: () => void
}) {
  const [open, setOpen] = useState(defaultOpen)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const close = useCallback(() => {
    setOpen(false)
    closeRef.current?.()
  }, [])
  const root = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  /** 打开时记下触发器的位置，Esc 关掉后把焦点还回去 */
  const opener = useRef<HTMLElement | null>(null)
  // 只有 dialog 类浮层锁焦点；下拉菜单锁住就没法 Tab 出去了
  useFocusTrap(open && panelRole === 'dialog', panel, { autofocus: 'self' })

  useEffect(() => {
    if (!open) return
    // 先记触发器，再移焦点：顺序反了，Esc 会把焦点还给菜单项
    opener.current = document.activeElement as HTMLElement | null
    if (menuNav) {
      panel.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus()
    }
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      close()
      // 只在这一种关闭路径回焦：点外面关说明用户已经在别的地方了
      const el = opener.current
      if (el && document.contains(el)) el.focus?.()
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, close, menuNav])

  /** 菜单内上下走：不包裹焦点陷阱，只在 menuitem 之间循环 */
  const onPanelKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!menuNav) return
    const list = Array.from(
      panel.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [],
    )
    if (!list.length) return
    const at = list.indexOf(document.activeElement as HTMLElement)
    let to = -1
    if (e.key === 'ArrowDown') to = at < 0 ? 0 : (at + 1) % list.length
    else if (e.key === 'ArrowUp') to = at <= 0 ? list.length - 1 : at - 1
    else if (e.key === 'Home') to = 0
    else if (e.key === 'End') to = list.length - 1
    else return
    e.preventDefault()
    list[to]?.focus()
  }

  return (
    <div ref={root} className="relative">
      {trigger({ open, toggle: () => (open ? close() : setOpen(true)) })}
      {open && (
        <div
          ref={panel}
          role={panelRole}
          aria-modal={panelRole === 'dialog' ? true : undefined}
          aria-label={label}
          tabIndex={panelRole === 'dialog' ? -1 : undefined}
          onKeyDown={onPanelKeyDown}
          className={cls(
            'menu-paper absolute top-full z-50',
            offset,
            align === 'right' ? 'right-0' : 'left-0',
            panelClassName,
          )}
        >
          {children(close)}
        </div>
      )}
    </div>
  )
}
