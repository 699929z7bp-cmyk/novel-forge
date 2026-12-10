import { useEffect, useState } from 'react'
import { applyUpdate, checkForUpdate, type UpdateInfo, type UpdateStatus } from '../lib/updater'

/**
 * 桌面端自更新提示条：启动检查一次，之后定时复查。有新版显示版本号与更新说明，
 * 点「立即更新」走 Rust 插件下载、验签、安装并重启；检查失败静默，不打断写作。
 * 网页版 / 未配置清单地址时 checkForUpdate 返回 null，本条不渲染。
 */
export function UpdateBanner() {
  const [info, setInfo] = useState<UpdateInfo | null>(null)
  const [status, setStatus] = useState<UpdateStatus>('idle')

  useEffect(() => {
    let alive = true
    const run = async () => {
      setStatus('checking')
      try {
        const next = await checkForUpdate()
        if (!alive) return
        if (next) {
          setInfo(next)
          setStatus('available')
        } else {
          setStatus('uptodate')
        }
      } catch {
        if (!alive) return
        setStatus('error')
      }
    }
    void run()
    const timer = window.setInterval(run, 30 * 60 * 1000)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [])

  if (status !== 'available' && status !== 'updating') return null

  const onApply = async () => {
    setStatus('updating')
    try {
      await applyUpdate()
    } catch {
      setStatus('available')
    }
  }

  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-brand/20 bg-brand/5 px-3 py-1.5 text-[11px] leading-none text-ink sm:px-5">
      <span className="min-w-0 flex-1 truncate">
        发现新版本 <span className="font-semibold">{info?.version}</span>
        {info?.notes ? ` — ${info.notes}` : ''}
      </span>
      {status === 'updating' ? (
        <span className="shrink-0 text-ink-soft">正在下载并安装…</span>
      ) : (
        <button
          onClick={onApply}
          className="shrink-0 rounded-md border border-brand/30 bg-surface px-2 py-1 text-[10px] font-medium text-brand hover:bg-brand/10"
        >
          立即更新
        </button>
      )}
      <button
        onClick={() => setStatus('idle')}
        aria-label="稍后提醒"
        title="稍后提醒"
        className="shrink-0 rounded-md px-1 text-[13px] leading-none text-ink-soft/60 hover:text-ink"
      >
        ×
      </button>
    </div>
  )
}