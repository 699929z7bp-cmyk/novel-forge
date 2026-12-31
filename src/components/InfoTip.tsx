import type { ReactNode } from 'react'
import { Popover } from './Popover'

/**
 * 口径说明：一个 28×28 的问号，点开一块纸面。
 *
 * 全站最小可点目标是 28（0.9.0 契约），所以不做 16px 的小图标 ——
 * 结论条上「这数怎么来的」必须点得到，而不是悬停才有一行 title。
 */
export function InfoTip({
  label,
  hint,
  align = 'right',
}: {
  /** 读屏念的名字，写「这些数怎么算的」这类完整句子 */
  label: string
  hint: ReactNode
  align?: 'left' | 'right'
}) {
  return (
    <Popover
      align={align}
      panelRole="group"
      label={label}
      panelClassName="w-[300px] p-3 text-small leading-relaxed text-ink-soft"
      trigger={({ open, toggle }) => (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-label={label}
          title={label}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line/80 text-micro text-ink-soft/85 transition-colors hover:bg-paper-deep hover:text-ink"
        >
          ?
        </button>
      )}
    >
      {() => <div className="space-y-1.5">{hint}</div>}
    </Popover>
  )
}
