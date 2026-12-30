import { useEffect, useRef } from 'react'
import { useEscClose } from '../lib/useEscClose'
import { useFocusTrap } from '../lib/useFocusTrap'
import { Kbd } from './ui'

/** 键位速查。放在这里而不是写进 README：写在文档里的快捷键，没人会翻。 */
const GROUPS: { label: string; items: { keys: string[]; desc: string }[] }[] = [
  {
    label: '全局',
    items: [
      { keys: ['Ctrl', ','], desc: '偏好设置（账号、外观、备份、AI）' },
      { keys: ['Ctrl', '\\'], desc: '折叠 / 展开侧栏（写作时多留一点正文宽度）' },
      { keys: ['Ctrl', 'K'], desc: '跳转面板：页面、章节、项目都从这里直达' },
      { keys: ['Ctrl', 'S'], desc: '立即保存当前章（平时会自动保存）' },
      { keys: ['Ctrl', 'Shift', 'D'], desc: '切换深色 / 浅色' },
      { keys: ['g', '1–8'], desc: 'g 后按数字直达对应阶段页（非输入时）' },
      { keys: ['?'], desc: '打开这份速查' },
      { keys: ['Esc'], desc: '关闭面板、抽屉或弹窗' },
    ],
  },
  {
    label: '正文',
    items: [
      { keys: ['Alt', '←'], desc: '上一章' },
      { keys: ['Alt', '→'], desc: '下一章' },
      { keys: ['Ctrl', 'F'], desc: '文内查找（命中处留一条底纹）' },
      { keys: ['Ctrl', 'Shift', 'Enter'], desc: '插入场景分隔（空一行加一条分界线）' },
      { keys: ['Home'], desc: '目录里按：跳第一章（End 跳最后一章）' },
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
  // 焦点已经在卡片上（下面的 useEffect），这里只管 Tab 首尾接环
  useFocusTrap(true, cardRef, { autofocus: false })

  useEffect(() => {
    // 焦点进面板：Esc 关掉后能回到开它的地方，Tab 也不会跑回背后页面
    cardRef.current?.focus()
  }, [])

  return (
    <div className="scrim fixed inset-0 z-50 flex items-start justify-center px-4 pt-[74px]" onClick={onClose}>
      <div
        ref={cardRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-help-title"
        className="sheet-paper w-full max-w-md overflow-hidden outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <span id="shortcuts-help-title" className="text-small font-semibold">键盘速查</span>
          <button onClick={onClose} className="min-h-7 text-small text-ink-soft/85 hover:text-ink" aria-label="关闭">
            Esc
          </button>
        </div>

        <div className="max-h-[372px] space-y-4 overflow-y-auto px-4 py-4 thin-scroll">
          {GROUPS.map((g) => (
            <div key={g.label}>
              <div className="mb-1.5 text-small font-medium tracking-[0.1em] text-ink-soft/85">{g.label}</div>
              <ul className="space-y-1.5">
                {g.items.map((it) => (
                  <li key={it.desc} className="flex items-center justify-between gap-3 text-small">
                    <span className="text-ink-soft">{it.desc}</span>
                    <span className="flex shrink-0 items-center gap-1">
                      {it.keys.map((k) => (
                        <Kbd key={k}>{k}</Kbd>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="border-t border-line px-4 py-2 text-small text-ink-soft/85">
          输入框里打字时，单键快捷键不触发，不会打断你。
        </div>
      </div>
    </div>
  )
}