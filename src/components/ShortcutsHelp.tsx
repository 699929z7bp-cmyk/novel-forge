import { useEffect, useRef } from 'react'
import { useEscClose } from '../lib/useEscClose'

/** 键位速查。放在这里而不是写进 README：写在文档里的快捷键，没人会翻。 */
const GROUPS: { label: string; items: { keys: string[]; desc: string }[] }[] = [
  {
    label: '全局',
    items: [
      { keys: ['Ctrl', 'K'], desc: '打开跳转面板（页面 / 章节 / 项目）' },
      { keys: ['Ctrl', 'S'], desc: '立即保存当前章（平时会自动保存）' },
      { keys: ['Ctrl', 'Shift', 'D'], desc: '切换深色 / 浅色' },
      { keys: ['?'], desc: '打开这份速查' },
      { keys: ['Esc'], desc: '关闭面板、抽屉或弹窗' },
    ],
  },
  {
    label: '正文',
    items: [
      { keys: ['Alt', '←'], desc: '上一章' },
      { keys: ['Alt', '→'], desc: '下一章' },
    ],
  },
  {
    label: '细纲表格',
    items: [
      { keys: ['Enter'], desc: '确认当前格并保存' },
      { keys: ['Tab'], desc: '移到下一格' },
    ],
  },
]

export function ShortcutsHelp({ onClose }: { onClose: () => void }) {
  useEscClose(true, onClose)
  const cardRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // 焦点进面板：Esc 关掉后能回到开它的地方，Tab 也不会跑回背后页面
    cardRef.current?.focus()
  }, [])

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-ink/30 px-4 pt-[12vh] backdrop-blur-sm" onClick={onClose}>
      <div
        ref={cardRef}
        tabIndex={-1}
        className="w-full max-w-md overflow-hidden rounded-2xl border border-line bg-surface shadow-[var(--shadow-card)] outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <span className="text-xs font-semibold">键盘速查</span>
          <button onClick={onClose} className="tap text-[11px] text-ink-soft/85 hover:text-ink" aria-label="关闭">
            Esc
          </button>
        </div>

        <div className="max-h-[60vh] space-y-4 overflow-y-auto px-4 py-4 thin-scroll">
          {GROUPS.map((g) => (
            <div key={g.label}>
              <div className="mb-1.5 text-[10px] font-medium tracking-[0.1em] text-ink-soft/85">{g.label}</div>
              <ul className="space-y-1.5">
                {g.items.map((it) => (
                  <li key={it.desc} className="flex items-center justify-between gap-3 text-[11.5px]">
                    <span className="text-ink-soft">{it.desc}</span>
                    <span className="flex shrink-0 items-center gap-1">
                      {it.keys.map((k) => (
                        <kbd
                          key={k}
                          className="rounded-md border border-line bg-paper-deep px-1.5 py-0.5 text-[10px] leading-none text-ink-soft"
                        >
                          {k}
                        </kbd>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="border-t border-line px-4 py-2 text-[10px] text-ink-soft/85">
          输入框里打字时，单键快捷键不触发，不会打断你。
        </div>
      </div>
    </div>
  )
}