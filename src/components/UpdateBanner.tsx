import { useCallback, useEffect, useState } from 'react'
import { applyUpdate, checkForUpdate, type UpdateInfo, type UpdateStatus } from '../lib/updater'

/**
 * 桌面端自更新提示条：启动检查一次，之后定时复查。有新版显示版本号与更新说明，
 * 点「立即更新」后流式下载（带进度条）、sha256 校验、静默安装并退出。
 * 检查失败不再静默：显示一条低调错误条，可重试或关闭，避免被误当成「已是最新」。
 * 网页版 checkForUpdate 返回 null，本条不渲染。
 */
export function UpdateBanner() {
  const [info, setInfo] = useState<UpdateInfo | null>(null)
  const [status, setStatus] = useState<UpdateStatus>('idle')
  const [downloaded, setDownloaded] = useState(0)
  const [total, setTotal] = useState(0)
  const [errMsg, setErrMsg] = useState('')

  const run = useCallback(async () => {
    setStatus('checking')
    try {
      const next = await checkForUpdate()
      if (next) {
        setInfo(next)
        setStatus('available')
      } else {
        setStatus('uptodate')
      }
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : '检查失败，请稍后再试')
      setStatus('error')
    }
  }, [])

  useEffect(() => {
    void run()
    const timer = window.setInterval(run, 30 * 60 * 1000)
    return () => window.clearInterval(timer)
  }, [run])

  if (status !== 'available' && status !== 'updating' && status !== 'error') return null

  const onApply = async () => {
    setStatus('updating')
    setDownloaded(0)
    setTotal(0)
    try {
      await applyUpdate((d, t) => {
        setDownloaded(d)
        setTotal(t)
      })
    } catch {
      setStatus('available')
    }
  }

  const pct = total > 0 ? Math.min(100, Math.round((downloaded / total) * 100)) : 0
  const mb = (n: number) => `${(n / 1048576).toFixed(1)}MB`

  if (status === 'error') {
    return (
      <div className="flex shrink-0 items-center gap-2 border-b border-line bg-surface py-1.5 text-small leading-none text-ink-soft px-7">
        <span className="min-w-0 flex-1 truncate">检查更新失败：{errMsg || '请检查网络或代理后重试'}</span>
        <button
          onClick={() => void run()}
          className="min-h-7 shrink-0 rounded-md border border-line bg-surface px-2 py-1 text-small font-medium text-ink-soft hover:bg-line/40"
        >
          重试
        </button>
        <button
          onClick={() => setStatus('idle')}
          aria-label="关闭"
          title="关闭"
          className="min-h-7 shrink-0 rounded-md px-1 text-h3 leading-none text-ink-soft/60 hover:text-ink"
        >
          ×
        </button>
      </div>
    )
  }

  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-brand/25 bg-brand/8 py-1.5 text-small leading-none text-ink px-7">
      <span className="min-w-0 flex-1 truncate">
        {status === 'updating' ? (
          total > 0 ? (
            <>
              正在下载更新 {pct}%（{mb(downloaded)} / {mb(total)}）
            </>
          ) : (
            '正在准备更新…'
          )
        ) : (
          <>
            发现新版本 <span className="font-semibold">{info?.version}</span>
            {info?.notes ? ` — ${info.notes}` : ''}
          </>
        )}
      </span>
      {status === 'updating' ? (
        <span className="flex w-32 shrink-0 items-center gap-2">
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-line">
            <span
              className="block h-full rounded-full bg-brand transition-[width] duration-200"
              style={{ width: `${pct}%` }}
            />
          </span>
          <span className="w-9 text-right tabular-nums text-ink-soft">{pct}%</span>
        </span>
      ) : (
        <button
          onClick={onApply}
          className="min-h-7 shrink-0 rounded-md border border-brand/25 bg-surface px-2 py-1 text-small font-medium text-brand hover:bg-brand/8"
        >
          立即更新
        </button>
      )}
      {status !== 'updating' && (
        <button
          onClick={() => setStatus('idle')}
          aria-label="稍后提醒"
          title="稍后提醒"
          className="min-h-7 shrink-0 rounded-md px-1 text-h3 leading-none text-ink-soft/60 hover:text-ink"
        >
          ×
        </button>
      )}
    </div>
  )
}