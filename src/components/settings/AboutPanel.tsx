import { useState } from 'react'
import { Badge, Btn, Section } from '../ui'
import { applyUpdate, checkForUpdate, type UpdateInfo } from '../../lib/updater'
import { APP_VERSION } from '../../lib/appInfo'

type CheckState = 'idle' | 'checking' | 'uptodate' | 'available' | 'error'

/**
 * 关于分区：版本 / 构建信息、手动检查更新与应用更新、更新机制与数据隐私说明。
 * 真实下载、验签、安装依赖 Rust 侧 updater 插件与托管清单；当前清单地址未配置时
 * checkForUpdate 返回 null，表现为「已是最新」，不会打断使用。
 */
export function AboutPanel() {
  const [state, setState] = useState<CheckState>('idle')
  const [info, setInfo] = useState<UpdateInfo | null>(null)
  const [busy, setBusy] = useState(false)

  const onCheck = async () => {
    setState('checking')
    setBusy(true)
    try {
      const next = await checkForUpdate()
      if (next) {
        setInfo(next)
        setState('available')
      } else {
        setState('uptodate')
      }
    } catch {
      setState('error')
    } finally {
      setBusy(false)
    }
  }

  const onApply = async () => {
    setState('checking')
    try {
      await applyUpdate()
    } catch {
      setState('available')
    }
  }

  return (
    <div className="space-y-4">
      <Section title="版本信息" desc="出问题时报版本号给开发者，比截图管用。">
        <div className="grid gap-2 text-[11px] text-ink-soft sm:grid-cols-3">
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

      <Section title="检查更新" desc="桌面安装包会后台下载更新包，验签后安装并重启；本机书稿数据不会动。">
        <div className="flex flex-wrap items-center gap-2">
          <Btn variant="primary" onClick={() => void onCheck()} disabled={busy}>
            {state === 'checking' ? '检查中…' : '检查更新'}
          </Btn>
          {state === 'uptodate' && <Badge tone="brand">已是最新版本</Badge>}
          {state === 'error' && <span className="text-[11px] text-red-600">检查失败，请稍后再试</span>}
        </div>
        {state === 'available' && info && (
          <div className="mt-3 space-y-2 rounded-lg border border-brand/20 bg-brand/5 px-3 py-2">
            <div className="text-xs font-medium">发现新版本 {info.version}</div>
            {info.notes && <div className="text-[11px] leading-relaxed text-ink-soft">{info.notes}</div>}
            <div className="flex gap-2 pt-1">
              <Btn variant="outline" size="sm" onClick={() => void onApply()}>
                立即更新
              </Btn>
            </div>
          </div>
        )}
      </Section>

      <Section title="更新与数据说明">
        <ul className="space-y-1.5 text-[11px] leading-relaxed text-ink-soft">
          <li>· 桌面版：优先下载相对上一版的改动部分；跨多个版本或首装时下载完整安装包。更新完成后重启一次生效，不用重新登录。</li>
          <li>· 网页版：页面刷新即拿到新前端；新 Service Worker 就绪后顶栏会提示刷新。</li>
          <li>· 书稿只存在本机浏览器数据库；换电脑靠「数据」分区导出整库 JSON，或登录账号云端同步。</li>
          <li>· AI 接口密钥只保存在本机会话，不随书上云，也不写进备份文件。</li>
          <li>· 快捷键：Ctrl+K 跳转，Ctrl+S 保存，Ctrl+Shift+D 切深浅，问号打开键位速查。</li>
        </ul>
      </Section>
    </div>
  )
}