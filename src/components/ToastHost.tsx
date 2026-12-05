import { useToast } from '../lib/toast'

const dot = {
  ok: 'bg-brand',
  error: 'bg-red-500',
  info: 'bg-ink-soft',
} as const

/** 挂在 App 最外层：弹窗、全屏编辑器里也能看见 */
export function ToastHost() {
  const items = useToast((s) => s.items)
  const dismiss = useToast((s) => s.dismiss)
  if (!items.length) return null

  return (
    <div className="pointer-events-none fixed bottom-20 left-1/2 z-[60] flex w-[min(92vw,30rem)] -translate-x-1/2 flex-col items-center gap-2 min-[880px]:bottom-5">
      {items.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => dismiss(t.id)}
          className="toast-in pointer-events-auto flex max-w-full items-center gap-2 rounded-lg bg-ink px-3.5 py-2 text-left text-xs leading-relaxed text-surface shadow-lg"
        >
          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot[t.tone]}`} />
          <span className="min-w-0">{t.msg}</span>
        </button>
      ))}
    </div>
  )
}