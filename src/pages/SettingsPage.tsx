import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Badge, Btn, PageHeader, Section } from '../components/ui'
import { AiConfig } from '../components/AiConfig'
import { SyncPanel } from '../components/SyncPanel'
import { BackupPanel } from '../components/BackupPanel'
import { AppearancePanel } from '../components/settings/AppearancePanel'
import { AboutPanel } from '../components/settings/AboutPanel'
import { toast } from '../lib/toast'
import { clearSettings, deleteAccount, lastUsername, readSettings, signout, wipeLocalData } from '../lib/sync'
import { getBaseUrl, isCustomBase, resetBaseUrl, setBaseUrl } from '../lib/cloud'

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
  /* 服务器地址：默认云端网关，也可换成自托管那套（server/） */
  const [editingBase, setEditingBase] = useState(false)
  const [baseDraft, setBaseDraft] = useState(() => getBaseUrl())
  const [custom, setCustom] = useState(() => isCustomBase())

  const saveBase = () => {
    try {
      setBaseUrl(baseDraft)
      /* 旧令牌只对旧服务器有效：换完必须重登，否则每个请求都是 401 */
      clearSettings()
      setSigned(false)
      setCustom(isCustomBase())
      setEditingBase(false)
      toast('服务器地址已换，请重新登录一次', 'ok')
    } catch (e) {
      toast(e instanceof Error ? e.message : '地址不对', 'error')
    }
  }

  const useDefaultBase = () => {
    resetBaseUrl()
    clearSettings()
    setSigned(false)
    setCustom(false)
    setBaseDraft(getBaseUrl())
    toast('已改回默认云端地址，请重新登录', 'ok')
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
        desc={__SINGLE_FILE__ ? '离线单文件版：数据、备份、AI 设置都在这一页，没有账号也没有云端。' : '账号、同步、AI 辅助都在这一页。写作相关的九个阶段不在这里。'}
        actions={<Badge tone={signed ? 'brand' : 'muted'}>{__SINGLE_FILE__ ? '离线版' : signed ? `已登录 · ${who || '账号'}` : '未登录'}</Badge>}
      />

      {__SINGLE_FILE__ && (
        <div className="rounded-xl border border-brand/35 bg-brand/[0.06] px-3 py-2.5 text-xs leading-relaxed text-ink">
          单文件离线版：没有账号、不连云端，所有内容只存在这台电脑的浏览器里。换电脑或把工作台交给别人时，用「数据」里的整库导出，再在新电脑的同一份 html 里导入。
        </div>
      )}

      <div className="flex flex-wrap gap-1.5 rounded-xl border border-line bg-surface p-1.5">
        {TABS.filter((t) => !__SINGLE_FILE__ || t.key !== 'sync').map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`flex-1 rounded-lg px-3 py-2 text-left transition-[color,background-color,border-color,box-shadow] ${
              tab === t.key ? 'bg-brand/10 text-ink' : 'text-ink-soft hover:text-ink'
            }`}
          >
            <div className="text-body font-medium">{t.label}</div>
            <div className="mt-0.5 text-xs text-ink-soft/85">{t.hint}</div>
          </button>
        ))}
      </div>

      {tab === 'account' && (__SINGLE_FILE__ ? (
        <Section
          title="不需要账号"
          desc="这是单文件离线版：没有账号系统，也没有云端服务，双击打开就能写。"
        >
          <div className="space-y-2 text-xs leading-relaxed text-ink-soft">
            <div>书、设定、正文都存在这台电脑的浏览器里；关掉再打开，还是原样。</div>
            <div>换电脑或把工作台交给别人：到「数据」导出整库 JSON，再在新电脑的同一份 html 里导入。</div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Btn variant="primary" onClick={() => setTab('data')}>去「数据」导出 / 导入</Btn>
          </div>
        </Section>
        ) : (
        <div className="space-y-4">
          <Section title="当前账号" desc="书都在云端：这台登录上，打开就是你的书库；换一台登录，同一份书库原样跟过去。">
            {signed ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="text-body font-semibold">{who || '这个账号'}</span>
                  <span className="text-xs text-ink-soft">云端已连接</span>
                </div>
                <div className="rounded-lg border border-line bg-paper/60 px-3 py-2 text-xs leading-relaxed text-ink-soft">
                  <div className="break-all">服务器：{getBaseUrl()}</div>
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

          <Section
            title="服务器地址"
            desc="默认连云端网关；要用自己的自托管服务（项目里 server/ 那套），把地址填成它给的网址，登录、同步、协作都走它。"
          >
            {editingBase ? (
              <div className="space-y-2">
                <input
                  value={baseDraft}
                  onChange={(e) => setBaseDraft(e.target.value)}
                  placeholder="http://localhost:8787 或 https://你的域名"
                  spellCheck={false}
                  autoComplete="off"
                  className="w-full rounded-lg border border-line bg-paper px-3 py-2 text-xs text-ink outline-none focus:border-brand"
                />
                <div className="text-xs text-ink-soft">换完要重新登录一次：旧令牌只对旧服务器有效。</div>
                <div className="flex flex-wrap gap-2">
                  <Btn variant="primary" onClick={saveBase}>保存并切换</Btn>
                  <Btn variant="ghost" onClick={() => { setEditingBase(false); setBaseDraft(getBaseUrl()) }}>取消</Btn>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="break-all rounded-lg border border-line bg-paper/60 px-3 py-2 text-xs text-ink-soft">{getBaseUrl()}</div>
                <div className="flex flex-wrap gap-2">
                  <Btn variant="outline" onClick={() => { setBaseDraft(getBaseUrl()); setEditingBase(true) }}>改服务器地址</Btn>
                  {custom && <Btn variant="ghost" onClick={useDefaultBase}>恢复默认云端</Btn>}
                </div>
              </div>
            )}
          </Section>

          <Section title="这个账号能做什么" desc="一句话：一个账号 = 一份云端的书库。">
            <ul className="space-y-1.5 text-xs leading-relaxed text-ink-soft">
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
                  <span className="text-xs text-warn">确认注销？此操作无法撤销。</span>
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

          <Section title="工作室与工具" desc="跨书管理页，不在写作主流程里，从这里进。">
            <div className="flex flex-wrap gap-2">
              <Btn variant="ghost" className="px-2.5 py-1 text-xs" onClick={() => navigate("/universe")}>宇宙 / 系列</Btn>
              <Btn variant="ghost" className="px-2.5 py-1 text-xs" onClick={() => navigate("/contracts")}>合同台账</Btn>
              <Btn variant="ghost" className="px-2.5 py-1 text-xs" onClick={() => navigate("/team")}>协作权限</Btn>
              <Btn variant="ghost" className="px-2.5 py-1 text-xs" onClick={() => navigate("/license")}>套餐席位</Btn>
              <Btn variant="ghost" className="px-2.5 py-1 text-xs" onClick={() => navigate("/compliance")}>合规自查</Btn>
              <Btn variant="ghost" className="px-2.5 py-1 text-xs" onClick={() => navigate("/verify")}>对标榜单</Btn>
            </div>
          </Section>

          <div className="flex flex-wrap gap-3 text-xs text-ink-soft">
            <button type="button" className="underline-offset-2 hover:text-brand hover:underline" onClick={() => navigate('/privacy')}>
              隐私政策
            </button>
            <button type="button" className="underline-offset-2 hover:text-brand hover:underline" onClick={() => navigate('/terms')}>
              用户协议
            </button>
          </div>
        </div>
        )
      )}

      {tab === 'sync' && !__SINGLE_FILE__ && <SyncPanel signed={signed} />}

      {tab === 'data' && <BackupPanel />}

      {tab === 'appearance' && <AppearancePanel />}

      {tab === 'about' && <AboutPanel />}

      {tab === 'ai' && (
        <div className="space-y-4">
          <Section title="接口配置" desc="只在这个浏览器里保存，不随书同步，也不会出现在云端。">
            <AiConfig />
          </Section>
          <Section title="它只做润色，不写正文" desc="这条边界写死在代码里。">
            <div className="space-y-1.5 text-xs leading-relaxed text-ink-soft">
              <div>· 方向页：只出「哪里不一样」的几种说法。</div>
              <div>· 正文页：选中一段可润色 / 降重 / 降 AI 味，换字换句，不换情节、不续写、不按细纲成章。</div>
              <button
                type="button"
                onClick={() => navigate('/ai')}
                className="mt-1 text-xs text-brand underline-offset-2 hover:underline"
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
