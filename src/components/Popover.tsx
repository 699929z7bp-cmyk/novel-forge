import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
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
    opener.current = document.activeElement as HTMLElement | null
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
  }, [open, close])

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