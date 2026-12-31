import { useEffect, useMemo, useState, type KeyboardEvent } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Btn, Input, PageHeader, Section } from '../components/ui'
import { AiConfig } from '../components/AiConfig'
import { SyncPanel } from '../components/SyncPanel'
import { BackupPanel } from '../components/BackupPanel'
import { DataSourcePanel } from '../components/settings/DataSourcePanel'
import { AppearancePanel } from '../components/settings/AppearancePanel'
import { AboutPanel } from '../components/settings/AboutPanel'
import { LicensePanel } from '../components/settings/LicensePanel'
import { CollabPanel } from '../components/settings/CollabPanel'
import { AdvancedPanel } from '../components/settings/AdvancedPanel'
import { EmailBlock, SecurityPanel } from '../components/settings/SecurityPanel'
import { toast } from '../lib/toast'
import { lastUsername, readSettings, signout } from '../lib/sync'

type Tab = 'account' | 'appearance' | 'sync' | 'data' | 'ai' | 'about' | 'advanced'

/**
 * 七个分区，按「用户要办什么事」排，不按模块排：
 * 账号与安全 / 写作偏好 / 云端与协作 / 数据与备份 / AI 与模型 / 关于与支持 / 高级。
 * 权益不再单列：那一页只有 177 px，整页只为说一句档位，并进账号页底部一张卡。
 * 高级放最后：服务器地址这种一年用不到一次、改错还会被登出的东西，不该摆在账号卡里。
 */
const TABS: { key: Tab; label: string; hint: string }[] = [
  { key: 'account', label: '账号与安全', hint: '谁在写、怎么退出' },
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
    // 旧链接 ?tab=plan 落到账号页：权益已经是账号页底部的一张卡，不留空页
    return isValidTab(t) ? t : 'account'
  })()
  const [tab, setTab] = useState<Tab>(initial)
  const [params, setParams] = useSearchParams()
  /** 设置搜索：按分区名 / 提示 / 关键词定位到分区，八个分区不用滚动找 */
  const [query, setQuery] = useState('')
  const KEYWORDS: Record<Tab, string> = {
    account: '账号 登录 退出 注销 安全 密码 权益 席位 档位 套餐',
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

  /**
   * 搜索筛完必须跟着跳：只筛左边不动右边，等于给用户看两个答案。
   * 当前分区被筛掉时落到第一条命中；无命中时不动（面板改由空态接管）。
   */
  useEffect(() => {
    if (!query.trim()) return
    if (matched.length === 0) return
    if (!matched.some((t) => t.key === tab)) goTab(matched[0].key)
    // goTab 每次渲染都是新函数，不作为依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, matched, tab])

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
      {/* 标题区只留标题 + 一句范围说明。徽标（已登录 · 林墨）与「返回工作台」都删了：
          顶栏头像已经是林墨，面包屑已经能回去，同一屏没必要说三遍 */}
      <PageHeader title="偏好设置" desc="七件事都在这一页；写作的九个阶段不在这里。" />

      <div className="flex items-start gap-4">
        <div className="sticky top-4 w-52 shrink-0 space-y-2">
          <div className="relative">
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && query) {
                  e.stopPropagation()
                  setQuery('')
                }
              }}
              placeholder="搜设置…"
              aria-label="搜索设置分区"
              className="h-9 pr-8 text-small"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="清空搜索"
                className="absolute right-1 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-md text-small text-ink-soft/85 hover:text-ink"
              >
                ×
              </button>
            )}
          </div>
          <div
            role="tablist"
            aria-label="设置分区"
            aria-orientation="vertical"
            onKeyDown={onTabKeyDown}
            className="rounded-xl border border-line bg-surface p-1.5"
          >
          {matched.length === 0 && (
            <div className="px-3 py-3 text-center text-small text-ink-soft/85">没有匹配的分区</div>
          )}
          {matched.map((t) => (
            <div key={t.key}>
              {t.key === 'about' && (
                <div className="mb-1 mt-2 flex items-center gap-2 px-2.5 text-small text-ink-soft/70">
                  <span className="h-px flex-1 bg-line" aria-hidden />
                  不常用
                </div>
              )}
              <button
                id={`settings-tab-${t.key}`}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                aria-controls={`settings-panel-${t.key}`}
                tabIndex={tab === t.key ? 0 : -1}
                onClick={() => goTab(t.key)}
                title={t.hint}
                className={`mb-0.5 flex h-10 w-full items-center gap-2 rounded-lg px-2.5 text-left text-small transition-colors ${
                  tab === t.key ? 'bg-brand/8 font-medium text-ink' : 'text-ink-soft hover:bg-paper/70 hover:text-ink'
                }`}
              >
                <span
                  aria-hidden
                  className={`h-4 w-0.5 shrink-0 rounded-full ${tab === t.key ? 'bg-brand' : 'bg-transparent'}`}
                />
                <span className="truncate">{t.label}</span>
              </button>
            </div>
          ))}
          </div>
        </div>

        {matched.some((t) => t.key === tab) ? (
        <div
          role="tabpanel"
          id={`settings-panel-${tab}`}
          aria-labelledby={`settings-tab-${tab}`}
          tabIndex={0}
          className="min-w-0 flex-1 space-y-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/45"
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
                    {/* 邮箱原来是单独一张卡（2026-12-30 D-8）：它本来就是「这个账号绑了什么」，
                        并进这张卡，账号页从 5 张降到 3 张 */}
                    <EmailBlock signed={signed} />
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

              <SecurityPanel who={who} signed={signed} onSignedOut={() => setSigned(false)} />

              {/* 权益、席位、授权码、激活历史：原来是独立一页（/license），2026-12-30 并进这里 */}
              <LicensePanel />
            </div>
          )}

          {tab === 'sync' && (
            <>
              <SyncPanel signed={signed} />
              {/* 原来独立成页的 /team：评审收件箱 + 我的身份 + 邀请码 */}
              <CollabPanel />
            </>
          )}

          {tab === 'data' && (
            <>
              <BackupPanel />
              <DataSourcePanel />
            </>
          )}

          {tab === 'appearance' && <AppearancePanel />}

          {tab === 'about' && <AboutPanel />}

          {tab === 'advanced' && <AdvancedPanel onSignedOut={() => setSigned(false)} />}

          {tab === 'ai' && (
            <div className="space-y-4">
              <Section title="接口配置" desc="只在这个浏览器里保存，不随书同步，也不会出现在云端。">
                <AiConfig />
              </Section>
              <Section title="它只出草稿和候选，不写正文" desc="AI 只做辅助，最终落笔始终由你决定。">
                {/* 三条 bullet 本来就在 /ai 全文里；这里只说结论，想读细节点进去 */}
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-small leading-relaxed text-ink-soft">
                    方向、大纲、正文三处，它都只递草稿和候选，改不改、留不留由你定。
                  </span>
                  <Btn variant="ghost" size="sm" onClick={() => navigate('/ai')}>
                    看完整说明 →
                  </Btn>
                </div>
              </Section>
            </div>
          )}
        </div>
        ) : (
          <div className="min-w-0 flex-1">
            <div className="rounded-xl border border-dashed border-line px-6 py-12 text-center">
              <div className="text-body font-medium text-ink">没有匹配「{query.trim()}」的分区</div>
              <p className="mt-1.5 text-small leading-relaxed text-ink-soft">
                试试「字号」「备份」「密码」，或者清空搜索看全部七个分区。
              </p>
              <Btn variant="outline" className="mt-3" onClick={() => setQuery('')}>
                清空搜索
              </Btn>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
