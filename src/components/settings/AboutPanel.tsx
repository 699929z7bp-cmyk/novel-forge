import { useState } from 'react'
import { Badge, Btn, Section } from '../ui'
import { applyUpdate, checkForUpdate, type UpdateInfo } from '../../lib/updater'
import { APP_VERSION } from '../../lib/appInfo'

type CheckState = 'idle' | 'checking' | 'uptodate' | 'available' | 'error'

/**
 * 关于分区：版本 / 构建信息、手动检查更新与应用更新、更新机制与数据隐私说明。
 * 桌面端清单经 Rust cloud_get 转发拉取；拉到清单且版本不更新 →「已是最新版本」，
 * 只有网络 / 请求失败才显示「检查失败」。下载、校验、静默安装由 Rust 侧命令完成。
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

  return (
    <div className="space-y-4">
      <Section title="版本信息" desc="出问题时报版本号给开发者，比截图管用。">
        <div className="grid gap-2 text-xs text-ink-soft sm:grid-cols-3">
          <div>
            版本 <span className="ml-1 font-medium text-ink">{APP_VERSION}</span>
          </div>
          <div>
            构建 <span className="ml-1 font-medium text-ink">{__BUILD_ID__}</span>
          </div>
          <div>
            打包时间 <span className="ml-1 font-medium text-ink">{__BUILD_TIME__}</span>
          </div>
        </div>
      </Section>

      <Section title="检查更新" desc="桌面版点「立即更新」后下载安装包（有进度条）、校验并静默安装，重启即生效；本机书稿数据不会动。">
        <div className="flex flex-wrap items-center gap-2">
          <Btn variant="primary" onClick={() => void onCheck()} disabled={busy || applying}>
            {state === 'checking' && !applying ? '检查中…' : '检查更新'}
          </Btn>
          {state === 'uptodate' && <Badge tone="brand">已是最新版本</Badge>}
          {state === 'error' && <span className="text-xs text-red-600">{err || '检查失败，请稍后再试'}</span>}
        </div>
        {state === 'available' && info && (
          <div className="mt-3 space-y-2 rounded-lg border border-brand/20 bg-brand/5 px-3 py-2">
            <div className="text-xs font-medium">发现新版本 {info.version}</div>
            {info.notes && <div className="text-xs leading-relaxed text-ink-soft">{info.notes}</div>}
            {applying ? (
              <div className="space-y-1.5 pt-1">
                <div className="text-xs text-ink-soft">
                  {dlTotal > 0 ? `正在下载 ${pct}%（${(dl / 1048576).toFixed(1)}MB / ${(dlTotal / 1048576).toFixed(1)}MB），安装完成后会自动重启` : '正在准备更新…'}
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
      </Section>

      <Section title="更新与数据说明">
        <ul className="space-y-1.5 text-xs leading-relaxed text-ink-soft">
          <li>· 桌面版：点「立即更新」后下载完整安装包、校验完整性，静默安装并自动重启，不用重新登录。首次从 0.1.2 升级需手动装一次，之后即可应用内更新。</li>
          <li>· 网页版：页面刷新即拿到新前端；新 Service Worker 就绪后顶栏会提示刷新。</li>
          <li>· 书稿只存在本机浏览器数据库；换电脑靠「数据」分区导出整库 JSON，或登录账号云端同步。</li>
          <li>· AI 接口密钥只保存在本机会话，不随书上云，也不写进备份文件。</li>
          <li>· 快捷键：Ctrl+K 跳转，Ctrl+S 保存，Ctrl+Shift+D 切深浅，问号打开键位速查。</li>
        </ul>
      </Section>
    </div>
  )
}