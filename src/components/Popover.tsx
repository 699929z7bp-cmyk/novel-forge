import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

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
  panelRole = 'menu',
  label,
  offset = 'mt-1',
}: {
  trigger: (state: { open: boolean; toggle: () => void }) => ReactNode
  children: (close: () => void) => ReactNode
  /** 面板贴哪一侧：靠右的按钮用 right，免得面板被挤出屏幕 */
  align?: 'left' | 'right'
  panelClassName?: string
  panelRole?: 'menu' | 'dialog' | 'group' | 'listbox'
  label?: string
  offset?: string
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={root} className="relative">
      {trigger({ open, toggle: () => setOpen((o) => !o) })}
      {open && (
        <div
          role={panelRole}
          aria-label={label}
          className={cls(
            'menu-paper absolute top-full z-50',
            offset,
            align === 'right' ? 'right-0' : 'left-0',
            panelClassName,
          )}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  )
}