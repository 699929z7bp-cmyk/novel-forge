import { useState } from 'react'
import { Badge, Btn, Section } from '../ui'
import { applyUpdate, checkForUpdate, isDesktop, type UpdateInfo } from '../../lib/updater'
import { APP_VERSION } from '../../lib/appInfo'
import { CHANGELOG, type ChangeEntry } from '../../lib/changelog'

type CheckState = 'idle' | 'checking' | 'uptodate' | 'available' | 'error'

/** 构建时注入的支持信息；没配就整块不出现，不摆一个空的联系方式 */
const SUPPORT_EMAIL = (import.meta.env.VITE_SUPPORT_EMAIL ?? '').trim()

/**
 * 更新日志：默认只列最近 5 个版本，其余折起来。
 *
 * 原来把 100 多个版本一次铺开，这一页 19,553 px —— 一屏 620 的窗口要看三十多屏，
 * 「最近改了什么」反而要往下翻找。最近 5 个够回答「这次更新动了什么」，
 * 想考古的再展开。
 */
function VersionList({ items }: { items: ChangeEntry[] }) {
  return (
    <ol className="space-y-2 text-small leading-relaxed">
      {items.map((c) => (
        <li key={c.version}>
          <div className="font-medium text-ink">
            {c.version}
            <span className="ml-2 font-normal text-ink-soft/85">{c.date}</span>
          </div>
          <ul className="mt-1 space-y-0.5 text-ink-soft">
            {c.notes.map((n) => (
              <li key={n}>· {n}</li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  )
}

/**
 * 关于分区：只对作者有用的三件事 —— 当前版本、检查更新、更新日志。
 * 桌面端拉到清单且版本不更新 → 「已是最新版本」，只有网络 / 请求失败才显示「检查失败」。
 * 网页版绝不给「已是最新」这种假结论。
 */
export function AboutPanel() {
  const [state, setState] = useState<CheckState>('idle')
  const [info, setInfo] = useState<UpdateInfo | null>(null)
  const [busy, setBusy] = useState(false)
  const [applying, setApplying] = useState(false)
  const [dl, setDl] = useState(0)
  const [dlTotal, setDlTotal] = useState(0)
  const [err, setErr] = useState('')

  const onCheck = async () => {
    setState('checking')
    setBusy(true)
    setErr('')
    try {
      const next = await checkForUpdate()
      if (next) {
        setInfo(next)
        setState('available')
      } else {
        setState('uptodate')
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : '检查失败，请稍后再试')
      setState('error')
    } finally {
      setBusy(false)
    }
  }

  const onApply = async () => {
    setApplying(true)
    setDl(0)
    setDlTotal(0)
    try {
      await applyUpdate((d, t) => {
        setDl(d)
        setDlTotal(t)
      })
    } catch {
      setApplying(false)
      setState('available')
    }
  }

  const pct = dlTotal > 0 ? Math.min(100, Math.round((dl / dlTotal) * 100)) : 0
  const desktop = isDesktop()
  const recent = CHANGELOG.slice(0, 5)
  const older = CHANGELOG.slice(recent.length)

  return (
    <div className="space-y-4">
      <Section title="版本信息">
        <div className="grid gap-2 text-small text-ink-soft grid-cols-2">
          <div>
            当前版本 <span className="ml-1 font-medium text-ink">{APP_VERSION}</span>
          </div>
          <div>
            使用方式 <span className="ml-1 font-medium text-ink">{desktop ? '桌面版' : '网页版'}</span>
          </div>
        </div>
      </Section>

      <Section
        title="检查更新"
        desc={desktop
          ? '点「立即更新」后会下载安装包、校验完整后自动安装，重启即生效；本机书稿不会动。'
          : '网页版刷新页面就是最新版本，无需在这里检查。'}
      >
        {!desktop ? (
          <div className="text-small text-ink-soft">刷新浏览器（Ctrl+R）即可使用最新版本。</div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Btn variant="primary" onClick={() => void onCheck()} disabled={busy || applying}>
                {state === 'checking' && !applying ? '检查中…' : '检查更新'}
              </Btn>
              {state === 'uptodate' && <Badge tone="brand">已是最新版本</Badge>}
              {state === 'error' && <span className="text-small text-danger-ink">{err || '检查失败，请稍后再试'}</span>}
            </div>
            {state === 'available' && info && (
              <div className="mt-3 space-y-2 rounded-lg border border-brand/25 bg-brand/8 px-3 py-2">
                <div className="text-small font-medium">发现新版本 {info.version}</div>
                {info.notes && <div className="text-small leading-relaxed text-ink-soft">{info.notes}</div>}
                {applying ? (
                  <div className="space-y-1.5 pt-1">
                    <div className="text-small text-ink-soft">
                      {dlTotal > 0
                        ? `正在下载 ${pct}%（${(dl / 1048576).toFixed(1)}MB / ${(dlTotal / 1048576).toFixed(1)}MB），安装完成后会自动重启`
                        : '正在准备更新…'}
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-line">
                      <div className="h-full rounded-full bg-brand transition-[width] duration-200" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                ) : (
                  <div className="flex gap-2 pt-1">
                    <Btn variant="outline" size="sm" onClick={() => void onApply()}>
                      立即更新
                    </Btn>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </Section>

      {SUPPORT_EMAIL && (
        <Section title="联系我们" desc="遇到问题可以写信给我们，我们会尽快回复。">
          <div className="text-small leading-relaxed text-ink-soft">
            邮箱：
            <a
              className="text-brand underline hover:no-underline"
              href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`[墨稿 ${APP_VERSION}] 问题反馈`)}`}
            >
              {SUPPORT_EMAIL}
            </a>
          </div>
        </Section>
      )}

      <Section title="更新日志" desc="最近 5 个版本；更早的折在里面，想考古再展开。">
        <VersionList items={recent} />
        {older.length > 0 && (
          <details className="mt-3 border-t border-line pt-2">
            <summary className="inline-flex h-7 cursor-pointer items-center text-small text-brand hover:underline">
              查看全部 {CHANGELOG.length} 个版本
            </summary>
            <div className="mt-2">
              <VersionList items={older} />
            </div>
          </details>
        )}
      </Section>
    </div>
  )
}
