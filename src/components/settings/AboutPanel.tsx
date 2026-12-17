import { useState } from 'react'
import { Badge, Btn, Section } from '../ui'
import { applyUpdate, checkForUpdate, isDesktop, type UpdateInfo } from '../../lib/updater'
import { APP_VERSION } from '../../lib/appInfo'
import { DEPENDENCY_LICENSES } from '../../lib/licenses'
import { CHANGELOG } from '../../lib/changelog'
import { recentErrors, clearErrors } from '../../lib/errorLog'
import { getBaseUrl } from '../../lib/cloud'
import { toast } from '../../lib/toast'

type CheckState = 'idle' | 'checking' | 'uptodate' | 'available' | 'error'

/** 构建时注入的法务 / 支持信息；没配就整块不出现，不摆一个空的「备案号：—」 */
const SUPPORT_EMAIL = (import.meta.env.VITE_SUPPORT_EMAIL ?? '').trim()
const LEGAL_ENTITY = (import.meta.env.VITE_LEGAL_ENTITY ?? '').trim()
const ICP = (import.meta.env.VITE_ICP ?? '').trim()

/**
 * 诊断文本：支持人员要的五样东西一次给全 —— 版本 / 构建 / 服务器 / 浏览器 / 最近错误。
 * 不含书稿内容，也不含令牌（只报「有没有登录」，不报令牌本身）。
 */
function diagText(desktop: boolean): string {
  const errs = recentErrors()
  const signed = (() => {
    try {
      return !!(localStorage.getItem('nf:sync-token') || sessionStorage.getItem('nf:sync-token'))
    } catch {
      return false
    }
  })()
  return [
    `版本：${APP_VERSION}`,
    `构建：${__BUILD_ID__}（${__BUILD_TIME__}）`,
    `运行环境：${desktop ? '桌面版' : '网页版'}`,
    `服务器：${getBaseUrl()}`,
    `登录状态：${signed ? '已登录' : '未登录'}`,
    `浏览器：${navigator.userAgent}`,
    `页面：${location.href}`,
    `最近错误（${errs.length} 条）：`,
    ...(errs.length
      ? errs.map((e) => `  · ${new Date(e.at).toLocaleString('zh-CN', { hour12: false })} [${e.where}] ${e.message}`)
      : ['  · 无']),
  ].join('\n')
}

/**
 * 关于分区：版本 / 构建信息、检查更新、反馈与合规、第三方许可。
 * 桌面端清单经 Rust cloud_get 转发拉取；拉到清单且版本不更新 →「已是最新版本」，
 * 只有网络 / 请求失败才显示「检查失败」。网页版绝不给「已是最新」这种假结论。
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

  const copyDiag = async () => {
    const text = diagText(isDesktop())
    try {
      await navigator.clipboard.writeText(text)
      toast('诊断信息已复制：粘贴给对方即可，里面没有书稿内容和令牌', 'ok')
    } catch {
      // 老浏览器 / 非安全上下文没有剪贴板权限：退回手动选中
      window.prompt('复制下面的诊断信息发给支持人员：', text)
    }
  }

  const pct = dlTotal > 0 ? Math.min(100, Math.round((dl / dlTotal) * 100)) : 0
  const desktop = isDesktop()
  const builtAt = (() => {
    const d = new Date(__BUILD_TIME__)
    if (Number.isNaN(d.getTime())) return __BUILD_TIME__
    return d.toLocaleString('zh-CN', { hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
  })()
  const errs = recentErrors()

  return (
    <div className="space-y-4">
      <Section
        title="版本信息"
        desc="出问题时报版本号给开发者，比截图管用；点「复制诊断信息」能一次把五样东西给全。"
        actions={
          <Btn variant="outline" size="sm" onClick={() => void copyDiag()}>
            复制诊断信息
          </Btn>
        }
      >
        <div className="grid gap-2 text-xs text-ink-soft sm:grid-cols-2">
          <div>
            版本 <span className="ml-1 font-medium text-ink">{APP_VERSION}</span>
          </div>
          <div>
            构建时间 <span className="ml-1 font-medium text-ink">{builtAt}</span>
          </div>
        </div>
        <details className="mt-2 text-xs text-ink-soft">
          <summary className="cursor-pointer select-none hover:text-ink">诊断信息</summary>
          <div className="mt-1.5 space-y-1 break-all rounded-lg border border-line bg-paper/60 px-3 py-2">
            <div>构建号：{__BUILD_ID__}</div>
            <div>打包时间（原始）：{__BUILD_TIME__}</div>
            <div>运行环境：{desktop ? '桌面版' : '网页版'}</div>
            <div>服务器：{getBaseUrl()}</div>
            <div>浏览器：{navigator.userAgent}</div>
            <div>
              最近错误：{errs.length === 0 ? '无' : `${errs.length} 条`}
              {errs.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    clearErrors()
                    toast('已清空本机错误记录', 'ok')
                  }}
                  className="ml-2 underline hover:text-ink"
                >
                  清空
                </button>
              )}
            </div>
            {errs.map((e) => (
              <div key={e.at} className="pl-3 text-ink-soft/85">
                · {new Date(e.at).toLocaleString('zh-CN', { hour12: false })} [{e.where}] {e.message}
              </div>
            ))}
          </div>
        </details>
      </Section>

      <Section
        title="检查更新"
        desc={desktop
          ? '点「立即更新」后下载安装包（有进度条）、校验并静默安装，重启即生效；本机书稿数据不会动。'
          : '网页版刷新页面就拿到最新前端，不需要在这里检查；下面的说明只针对桌面版。'}
      >
        {!desktop ? (
          <div className="text-xs text-ink-soft">刷新浏览器（Ctrl+R）即是最新版本。</div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Btn variant="primary" onClick={() => void onCheck()} disabled={busy || applying}>
                {state === 'checking' && !applying ? '检查中…' : '检查更新'}
              </Btn>
              {state === 'uptodate' && <Badge tone="brand">已是最新版本</Badge>}
              {state === 'error' && <span className="text-xs text-danger-ink">{err || '检查失败，请稍后再试'}</span>}
            </div>
            {state === 'available' && info && (
              <div className="mt-3 space-y-2 rounded-lg border border-brand/20 bg-brand/5 px-3 py-2">
                <div className="text-xs font-medium">发现新版本 {info.version}</div>
                {info.notes && <div className="text-xs leading-relaxed text-ink-soft">{info.notes}</div>}
                {applying ? (
                  <div className="space-y-1.5 pt-1">
                    <div className="text-xs text-ink-soft">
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

      <Section
        title="反馈与支持"
        desc="报问题时附上「复制诊断信息」的内容：有版本、服务器和最近错误，能少来回好几轮。"
      >
        <div className="space-y-2 text-xs leading-relaxed text-ink-soft">
          {SUPPORT_EMAIL ? (
            <div>
              反馈邮箱：
              <a
                className="ml-1 text-brand underline hover:no-underline"
                href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`[墨稿 ${APP_VERSION}] 问题反馈`)}`}
              >
                {SUPPORT_EMAIL}
              </a>
            </div>
          ) : (
            <div>这个构建没有内置反馈邮箱：把「复制诊断信息」的内容发给你拿到软件的那一方，或在该项目的仓库里提 Issue。</div>
          )}
          <div>反馈时请勿附整本书稿；需要复现时给的是「本机快照」，不是你正在写的正文。</div>
        </div>
      </Section>

      <Section title="更新日志" desc="从本版开始记录；更早的历史在仓库提交记录里。">
        <ol className="space-y-2 text-xs leading-relaxed">
          {CHANGELOG.map((c) => (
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
      </Section>

      <Section title="更新与数据说明">
        <ul className="space-y-1.5 text-xs leading-relaxed text-ink-soft">
          <li>· 桌面版：点「立即更新」后下载完整安装包、校验完整性，静默安装并自动重启，不用重新登录。</li>
          <li>· 网页版：页面刷新即拿到新前端；新 Service Worker 就绪后顶栏会提示刷新。</li>
          <li>· 书稿只存在本机浏览器数据库；换电脑靠「数据」分区导出整库 JSON，或登录账号云端同步。</li>
          <li>· AI 接口密钥按你选的策略保存（默认仅本次会话），不随书上云，也不写进备份文件。</li>
          <li>· 快捷键：Ctrl+K 跳转，Ctrl+S 保存，Ctrl+Shift+D 切深浅，问号打开键位速查。</li>
        </ul>
      </Section>

      <Section title="开源许可" desc="这里只列直接依赖；传递依赖的许可证在各包自己的 LICENSE 文件里。">
        <details className="text-xs text-ink-soft">
          <summary className="cursor-pointer select-none hover:text-ink">
            共 {DEPENDENCY_LICENSES.length} 个直接依赖（运行时 {DEPENDENCY_LICENSES.filter((d) => d.kind === 'runtime').length} 个）
          </summary>
          <ul className="mt-2 space-y-1">
            {DEPENDENCY_LICENSES.map((d) => (
              <li key={d.name} className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-medium text-ink">{d.name}</span>
                <span className="text-ink-soft/85">{d.version || '—'}</span>
                <span className={d.license === 'UNKNOWN' ? 'text-warn' : ''}>{d.license}</span>
                <span className="text-ink-soft/60">{d.kind === 'runtime' ? '运行时' : '构建期'}</span>
              </li>
            ))}
          </ul>
        </details>
      </Section>

      {LEGAL_ENTITY && (
        <Section title="服务主体">
          <div className="space-y-1 text-xs leading-relaxed text-ink-soft">
            <div>运营主体：{LEGAL_ENTITY}</div>
            {ICP && <div>备案号：{ICP}</div>}
          </div>
        </Section>
      )}
    </div>
  )
}
