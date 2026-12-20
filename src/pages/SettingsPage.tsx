import { useEffect, useMemo, useState, type KeyboardEvent } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Badge, Btn, Input, PageHeader, Section } from '../components/ui'
import { AiConfig } from '../components/AiConfig'
import { SyncPanel } from '../components/SyncPanel'
import { BackupPanel } from '../components/BackupPanel'
import { AppearancePanel } from '../components/settings/AppearancePanel'
import { AboutPanel } from '../components/settings/AboutPanel'
import { PlanPanel } from '../components/settings/PlanPanel'
import { AdvancedPanel } from '../components/settings/AdvancedPanel'
import { SecurityPanel } from '../components/settings/SecurityPanel'
import { toast } from '../lib/toast'
import { lastUsername, readSettings, signout } from '../lib/sync'

type Tab = 'account' | 'plan' | 'appearance' | 'sync' | 'data' | 'ai' | 'about' | 'advanced'

/**
 * 分区按「用户要办什么事」分组，而不是把六块平铺：
 * 账号与安全 / 权益与席位 / 写作偏好 / 云端与协作 / 数据与备份 / AI 与模型 / 关于与支持 / 高级。
 * 高级放最后：服务器地址这种一年用不到一次、改错还会被登出的东西，不该摆在账号卡里。
 */
const TABS: { key: Tab; label: string; hint: string }[] = [
  { key: 'account', label: '账号与安全', hint: '谁在写、怎么退出' },
  { key: 'plan', label: '权益与席位', hint: '当前档位与席位' },
  { key: 'appearance', label: '写作偏好', hint: '深浅 / 配色 / 排版' },
  { key: 'sync', label: '云端与协作', hint: '同步 / 邀请 / 冲突' },
  { key: 'data', label: '数据与备份', hint: '导出 / 快照 / 占用' },
  { key: 'ai', label: 'AI 与模型', hint: '接口 / 密钥 / 外发' },
  { key: 'about', label: '关于与支持', hint: '版本 / 更新 / 协议' },
  { key: 'advanced', label: '高级', hint: '服务器地址与重置' },
]

/** 老链接（?tab=about 等）照旧能用；原来的六个 key 全部保留 */
const isValidTab = (v: string | null): v is Tab => TABS.some((t) => t.key === v)

/**
 * 设置：账号、套餐、外观、同步、数据、AI、关于、高级都收在这一页。
 * 同步分区里只放同步本身的东西 —— 登录、退出、AI 配置都不许混进来。
 */
export function SettingsPage() {
  const navigate = useNavigate()
  const loc = useLocation()
  const initial = ((): Tab => {
    const t = new URLSearchParams(loc.search).get('tab')
    return isValidTab(t) ? t : 'account'
  })()
  const [tab, setTab] = useState<Tab>(initial)
  const [params, setParams] = useSearchParams()
  /** 设置搜索：按分区名 / 提示 / 关键词定位到分区，八个分区不用滚动找 */
  const [query, setQuery] = useState('')
  const KEYWORDS: Record<Tab, string> = {
    account: '账号 登录 退出 注销 安全 密码',
    plan: '权益 席位 套餐 档位 版本',
    appearance: '外观 主题 深浅 配色 排版 字号 密度 专注 高对比',
    sync: '同步 云端 邀请 协作 冲突 服务器',
    data: '数据 备份 导出 快照 占用 清空',
    ai: 'ai 模型 接口 密钥 外发 温度',
    about: '关于 版本 更新 协议 隐私 条款 帮助',
    advanced: '高级 服务器地址 重置 危险',
  }
  const matched = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return TABS
    return TABS.filter((t) =>
      `${t.label} ${t.hint} ${KEYWORDS[t.key]}`.toLowerCase().includes(q),
    )
  }, [query])

  /* 分区要进 URL：能分享、能刷新、后退回上一分区而不是直接离开设置页 */
  const goTab = (key: Tab) => {
    setTab(key)
    const next = new URLSearchParams(params)
    if (key === 'account') next.delete('tab')
    else next.set('tab', key)
    setParams(next)
  }

  const onTabKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
    e.preventDefault()
    const keys = TABS.map((t) => t.key)
    const cur = keys.indexOf(tab)
    const forward = e.key === 'ArrowDown' || e.key === 'ArrowRight'
    const next =
      e.key === 'Home' ? 0
      : e.key === 'End' ? keys.length - 1
      : (cur + (forward ? 1 : -1) + keys.length) % keys.length
    goTab(keys[next])
    requestAnimationFrame(() => document.getElementById(`settings-tab-${keys[next]}`)?.focus())
  }

  // 同一个页面里换 URL（比如从 AI 页点「去设置里配」再回来）也要换分区
  useEffect(() => {
    const t = new URLSearchParams(loc.search).get('tab')
    setTab(isValidTab(t) ? t : 'account')
  }, [loc.search])

  const [signed, setSigned] = useState(() => !!readSettings())
  const [who] = useState(() => lastUsername())
  const [busy, setBusy] = useState(false)

  const logout = async () => {
    setBusy(true)
    try {
      await signout()
      setSigned(false)
      toast('已退出登录；账号里的书都在云端', 'ok')
      navigate('/login')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="偏好设置"
        desc="账号、权益、写作偏好、同步、数据、AI 都在这一页。写作相关的九个阶段不在这里。"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={signed ? 'brand' : 'muted'}>{signed ? `已登录 · ${who || '账号'}` : '未登录'}</Badge>
            <Btn variant="outline" onClick={() => navigate('/overview')}>返回工作台</Btn>
          </div>
        }
      />

      <div className="flex items-start gap-4">
        <div className="sticky top-4 w-52 shrink-0 space-y-2">
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜设置…"
            aria-label="搜索设置分区"
            className="h-9 text-small"
          />
          <div
            role="tablist"
            aria-label="设置分区"
            aria-orientation="vertical"
            onKeyDown={onTabKeyDown}
            className="rounded-xl border border-line bg-surface p-1.5"
          >
          {matched.length === 0 && (
            <div className="px-3 py-4 text-center text-small text-ink-soft/85">没找到相关分区</div>
          )}
          {matched.map((t) => (
            <button
              key={t.key}
              id={`settings-tab-${t.key}`}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              aria-controls={`settings-panel-${t.key}`}
              tabIndex={tab === t.key ? 0 : -1}
              onClick={() => goTab(t.key)}
              className={`group mb-0.5 w-full rounded-lg px-3 py-2 text-left text-body transition-[color,background-color,border-color,box-shadow] ${
                tab === t.key ? 'bg-brand/10 text-ink' : 'text-ink-soft hover:bg-paper/70 hover:text-ink'
              }`}
            >
              <div className="font-medium">{t.label}</div>
              <div className={`mt-0.5 text-small text-ink-soft transition-opacity ${tab === t.key ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
                {t.hint}
              </div>
            </button>
          ))}
          </div>
        </div>

        <div
          role="tabpanel"
          id={`settings-panel-${tab}`}
          aria-labelledby={`settings-tab-${tab}`}
          tabIndex={0}
          className="min-w-0 flex-1 space-y-4 focus:outline-none"
        >
          {tab === 'account' && (
            <div className="space-y-4">
              <Section title="当前账号" desc="书都在云端：这台登录上，打开就是你的书库；换一台登录，同一份书库原样跟过去。">
                {signed ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="text-body font-semibold">{who || '这个账号'}</span>
                      <span className="text-small text-ink-soft">云端已连接</span>
                    </div>
                    <div className="rounded-lg border border-line bg-paper/60 px-3 py-2 text-small leading-relaxed text-ink-soft">
                      <div>登录状态会记住；关掉再开还是登录中，不用重输密码。</div>
                      <div className="mt-1">连的是哪台服务器，在「高级」里看。</div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Btn variant="outline" onClick={() => navigate('/login')}>
                        换账号
                      </Btn>
                      <Btn variant="ghost" onClick={logout} disabled={busy}>
                        {busy ? '退出中…' : '退出登录'}
                      </Btn>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="text-small text-ink-soft">现在没有登录。登录后才能同步。</div>
                    <Btn variant="primary" onClick={() => navigate('/login')}>
                      去登录
                    </Btn>
                  </div>
                )}
              </Section>

              <Section title="这个账号能做什么" desc="一句话：一个账号 = 一份云端的书库。">
                <ul className="space-y-1.5 text-small leading-relaxed text-ink-soft">
                  <li>· 换电脑：同一个用户名密码登录，书自动落地，正文、细纲、设定都在。</li>
                  <li>· 一起写：所有者生成邀请码，对方用自己的账号加入同一本书，按字段留时间戳合并。</li>
                  <li>· 删除有墓碑：删掉的章不会因为别人还有旧稿就复活。</li>
                  <li>· 忘了密码：绑定邮箱后，可在登录页用验证码重设；未绑定邮箱请联系服务方协助找回。</li>
                </ul>
              </Section>

              <SecurityPanel who={who} signed={signed} onSignedOut={() => setSigned(false)} />

              <Section title="更多工具" desc="不在写作主流程里，需要时从这里进。">
                <div className="flex flex-wrap gap-2">
                  <Btn variant="ghost" className="px-2.5 py-1 text-small" onClick={() => navigate('/verify')}>对标榜单</Btn>
                </div>
              </Section>
            </div>
          )}

          {tab === 'plan' && <PlanPanel />}

          {tab === 'sync' && <SyncPanel signed={signed} />}

          {tab === 'data' && <BackupPanel />}

          {tab === 'appearance' && <AppearancePanel />}

          {tab === 'about' && <AboutPanel />}

          {tab === 'advanced' && <AdvancedPanel onSignedOut={() => setSigned(false)} />}

          {tab === 'ai' && (
            <div className="space-y-4">
              <Section title="接口配置" desc="只在这个浏览器里保存，不随书同步，也不会出现在云端。">
                <AiConfig />
              </Section>
              <Section title="它只出草稿和候选，不写正文" desc="AI 只做辅助，最终落笔始终由你决定。">
                <div className="space-y-1.5 text-small leading-relaxed text-ink-soft">
                  <div>· 方向页：整页方向草稿（六维 / 定位 / 纪律）与「哪里不一样」的候选。</div>
                  <div>· 大纲页：给已有卷补空白四件事、评审现有卷纲；手写内容默认不动。</div>
                  <div>· 正文页：选中一段可润色 / 降重 / 降 AI 味，换字换句，不换情节、不续写、不按细纲成章。</div>
                  <button
                    type="button"
                    onClick={() => navigate('/ai')}
                    className="mt-1 text-small text-brand underline-offset-2 hover:underline"
                  >
                    看完整说明 →
                  </button>
                </div>
              </Section>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
