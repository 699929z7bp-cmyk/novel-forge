import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Badge, Btn, PageHeader, Section } from '../components/ui'
import { AiConfig } from '../components/AiConfig'
import { SyncPanel } from '../components/SyncPanel'
import { BackupPanel } from '../components/BackupPanel'
import { AppearancePanel } from '../components/settings/AppearancePanel'
import { AboutPanel } from '../components/settings/AboutPanel'
import { toast } from '../lib/toast'
import { deleteAccount, lastUsername, readSettings, signout, wipeLocalData } from '../lib/sync'
import { CLOUD_BASE } from '../lib/cloud'

type Tab = 'account' | 'appearance' | 'sync' | 'data' | 'ai' | 'about'

const TABS: { key: Tab; label: string; hint: string }[] = [
  { key: 'account', label: '账号', hint: '谁在写、怎么退出' },
  { key: 'appearance', label: '外观', hint: '深浅 / 配色 / 排版' },
  { key: 'sync', label: '同步', hint: '推拉这本书' },
  { key: 'data', label: '数据', hint: '导出 / 恢复整库' },
  { key: 'ai', label: 'AI 辅助', hint: '接口与开关' },
  { key: 'about', label: '关于', hint: '版本与更新' },
]

const isValidTab = (v: string | null): v is Tab => TABS.some((t) => t.key === v)

/**
 * 设置：账号、外观、同步、数据、AI、关于都收在这一页，侧栏只留一个入口。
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

  // 同一个页面里换 URL（比如从 AI 页点「去设置里配」再回来）也要换分区
  useEffect(() => {
    const t = new URLSearchParams(loc.search).get('tab')
    setTab(isValidTab(t) ? t : 'account')
  }, [loc.search])
  const [signed, setSigned] = useState(() => !!readSettings())
  const [who, setWho] = useState(() => lastUsername())
  const [busy, setBusy] = useState(false)

  const logout = async () => {
    setBusy(true)
    try {
      await signout()
      setSigned(false)
      setWho('')
      toast('已退出登录；账号里的书都在云端', 'ok')
      navigate('/login')
    } finally {
      setBusy(false)
    }
  }
  const [confirmDel, setConfirmDel] = useState(false)

  const delAccount = async () => {
    setBusy(true)
    try {
      await deleteAccount()
      await wipeLocalData()
      toast('账号与云端书库已删除，本机缓存已清空', 'ok')
      navigate('/login')
    } catch (e) {
      toast(e instanceof Error ? e.message : '注销失败，请稍后再试', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="设置"
        desc="账号、同步、AI 辅助都在这一页。写作相关的九个阶段不在这里。"
        actions={<Badge tone={signed ? 'brand' : 'muted'}>{signed ? `已登录 · ${who || '账号'}` : '未登录'}</Badge>}
      />

      <div className="flex flex-wrap gap-1.5 rounded-xl border border-line bg-surface p-1.5">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`flex-1 rounded-lg px-3 py-2 text-left transition-[color,background-color,border-color,box-shadow] ${
              tab === t.key ? 'bg-brand/10 text-ink' : 'text-ink-soft hover:text-ink'
            }`}
          >
            <div className="text-[13px] font-medium">{t.label}</div>
            <div className="mt-0.5 text-[10px] text-ink-soft/85">{t.hint}</div>
          </button>
        ))}
      </div>

      {tab === 'account' && (
        <div className="space-y-4">
          <Section title="当前账号" desc="书都在云端：这台登录上，打开就是你的书库；换一台登录，同一份书库原样跟过去。">
            {signed ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="text-[20px] font-semibold">{who || '这个账号'}</span>
                  <span className="text-[11px] text-ink-soft">云端已连接</span>
                </div>
                <div className="rounded-lg border border-line bg-paper/60 px-3 py-2 text-[11px] leading-relaxed text-ink-soft">
                  <div>服务器：{CLOUD_BASE.replace('https://', '').replace('.api.tcloudbasegateway.com', '')}</div>
                  <div className="mt-1">登录状态会记住；关掉再开还是登录中，不用重输密码。</div>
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
                <div className="text-[12px] text-ink-soft">现在没有登录。登录后才能同步。</div>
                <Btn variant="primary" onClick={() => navigate('/login')}>
                  去登录
                </Btn>
              </div>
            )}
          </Section>

          <Section title="这个账号能做什么" desc="一句话：一个账号 = 一份云端的书库。">
            <ul className="space-y-1.5 text-[11px] leading-relaxed text-ink-soft">
              <li>· 换电脑：同一个用户名密码登录，书自动落地，正文、细纲、设定都在。</li>
              <li>· 一起写：所有者生成邀请码，对方用自己的账号加入同一本书，按字段留时间戳合并。</li>
              <li>· 删除有墓碑：删掉的章不会因为别人还有旧稿就复活。</li>
              <li>· 忘了密码：目前只能重开账号（找回功能未做）。</li>
            </ul>
          </Section>

          <Section title="注销账号" desc="删除云端这个账号及其名下全部书库（项目、成员、正文、设定一并清除），不可恢复。建议先到「数据」分区导出备份。">
            <div className="flex flex-wrap items-center gap-2">
              {confirmDel ? (
                <>
                  <span className="text-[11px] text-warn">确认注销？此操作无法撤销。</span>
                  <Btn variant="outline" onClick={() => void delAccount()} disabled={busy}>
                    {busy ? '注销中…' : '确认注销'}
                  </Btn>
                  <Btn variant="ghost" onClick={() => setConfirmDel(false)}>再想想</Btn>
                </>
              ) : (
                <Btn variant="ghost" onClick={() => setConfirmDel(true)}>注销账号</Btn>
              )}
            </div>
          </Section>

          <div className="flex flex-wrap gap-3 text-[11px] text-ink-soft">
            <button type="button" className="underline-offset-2 hover:text-brand hover:underline" onClick={() => navigate('/privacy')}>
              隐私政策
            </button>
            <button type="button" className="underline-offset-2 hover:text-brand hover:underline" onClick={() => navigate('/terms')}>
              用户协议
            </button>
          </div>
        </div>
      )}

      {tab === 'sync' && <SyncPanel signed={signed} />}

      {tab === 'data' && <BackupPanel />}

      {tab === 'appearance' && <AppearancePanel />}

      {tab === 'about' && <AboutPanel />}

      {tab === 'ai' && (
        <div className="space-y-4">
          <Section title="接口配置" desc="只在这个浏览器里保存，不随书同步，也不会出现在云端。">
            <AiConfig />
          </Section>
          <Section title="它只做润色，不写正文" desc="这条边界写死在代码里。">
            <div className="space-y-1.5 text-[11px] leading-relaxed text-ink-soft">
              <div>· 验证页：只出「3 个差异化备选」，采纳才填进空格。</div>
              <div>· 方向页：只出「哪里不一样」的几种说法。</div>
              <div>· 正文页：选中一段可润色 / 降重 / 降 AI 味，换字换句，不换情节、不续写、不按细纲成章。</div>
              <button
                type="button"
                onClick={() => navigate('/ai')}
                className="mt-1 text-[11px] text-brand underline-offset-2 hover:underline"
              >
                看完整说明 →
              </button>
            </div>
          </Section>
        </div>
      )}
    </div>
  )
}
