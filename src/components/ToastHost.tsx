import { useToast } from '../lib/toast'

const dot = {
  ok: 'bg-brand',
  error: 'bg-danger-dot',
  info: 'bg-ink-soft',
} as const

/**
 * 挂在 App 最外层：弹窗、全屏编辑器里也能看见。
 *
 * 一条 toast 现在是「外层容器 + 文字 + 可选动作」：
 * 以前整条是一个 button，想加「撤销」就只能 button 套 button；
 * 现在文字区单独可点（点了就关掉），动作按钮是它的兄弟节点。
 */
export function ToastHost() {
  const items = useToast((s) => s.items)
  const dismiss = useToast((s) => s.dismiss)
  if (!items.length) return null

  return (
    <div className="pointer-events-none fixed bottom-20 left-1/2 z-[60] flex w-[min(92vw,30rem)] -translate-x-1/2 flex-col items-center gap-2 min-[880px]:bottom-5">
      {items.map((t) => (
        <div
          key={t.id}
          role="status"
          className="toast-in pointer-events-auto flex max-w-full items-center gap-2 rounded-lg bg-ink px-3.5 py-2 text-small leading-relaxed text-surface shadow-lg"
        >
          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot[t.tone]}`} />
          <button
            type="button"
            onClick={() => dismiss(t.id)}
            className="min-w-0 flex-1 text-left"
            title="点一下收起"
          >
            {t.msg}
          </button>
          {t.action && (
            <button
              type="button"
              onClick={() => {
                dismiss(t.id)
                t.action!.run()
              }}
              className="-my-1 shrink-0 rounded-md border border-surface/25 px-2 py-1 text-small font-medium text-surface transition-colors hover:bg-surface/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-surface/60"
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  )
}