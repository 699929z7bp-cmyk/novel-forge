import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { signout } from '../lib/sync'
import { toast } from '../lib/toast'
import { notifyAuthChanged, useAuth } from '../lib/useAuth'
import { PLAN_CHANGED, loadPlan, planOf } from '../lib/license'
import { Popover } from './Popover'
import { Kbd } from './ui'

/**
 * 顶栏账号入口：一行身份摘要 + 五个去处。
 *
 * 菜单只放「真正不同的去处」。之前八项里「偏好设置 / 账号与安全」两个名字打到同一个
 * 页面（只差 query），「权益与席位」又要再点三次才看得见档位——菜单越长，越像导航栏，
 * 越没人看。现在四项 + 退出：
 *   偏好设置（Ctrl ,）· 云端与协作 · 数据与备份 · 关于墨稿 · 退出登录
 * 账号安全在「偏好设置 → 账号与安全」里，档位直接写进头部身份行，快捷键在顶栏 `?`。
 *
 * 这里没有「未登录」分支：FirstRunGate 没令牌就回 /login，工作台里渲染不到未登录态。
 */
export function AccountMenu({ todayHint }: { todayHint?: string }) {
  const { who } = useAuth()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [planName, setPlanName] = useState(() => planOf(loadPlan()).name)
  const display = who || '账号'

  // 授权页激活后档位会变，头部要跟着变，不必刷新
  useEffect(() => {
    const onPlan = () => setPlanName(planOf(loadPlan()).name)
    window.addEventListener(PLAN_CHANGED, onPlan)
    return () => window.removeEventListener(PLAN_CHANGED, onPlan)
  }, [])

  const logout = async () => {
    setBusy(true)
    try {
      await signout()
      notifyAuthChanged()
      toast('已退出登录；账号里的书都在云端', 'ok')
      // 退出即回登录页：本机虽有稿，未登录不再留在工作台
      navigate('/login')
    } catch (e) {
      toast(e instanceof Error ? e.message : '退出失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  const initial = display.slice(0, 1).toUpperCase()
  const item = 'menu-item flex w-full items-center justify-between gap-2.5 px-2 py-1.5 text-left'
  const group = 'mt-1 space-y-0.5 border-t border-line pt-1'

  return (
    <Popover
      align="right"
      panelRole="menu"
      menuNav
      offset="mt-1.5"
      label="账号菜单"
      panelClassName="w-[236px] overflow-hidden p-1.5"
      trigger={({ open, toggle }) => (
        <button
          type="button"
          onClick={toggle}
          aria-haspopup="menu"
          aria-expanded={open}
          title={`账号：${display}${todayHint ? ` · ${todayHint}` : ''}`}
          className="inline-flex h-7 items-center gap-1.5 rounded-md px-1 text-small leading-none text-ink-soft transition-colors hover-solid hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/45"
        >
          <span
            className="grid h-5 w-5 place-items-center rounded-full bg-brand text-small font-semibold text-surface"
            aria-hidden
          >
            {initial}
          </span>
          <span className="inline max-w-[88px] truncate">{display}</span>
        </button>
      )}
    >
      {(close) => (
        <>
          {/* 一行身份摘要：名字 + 档位。原来「已登录」那行是废话，删掉后 60 px 变 24 px */}
          <div className="flex items-baseline gap-1.5 px-2 pb-1.5 pt-1">
            <span className="truncate text-body font-medium leading-6">{display}</span>
            <span className="shrink-0 text-small leading-6 text-ink-soft">· {planName}</span>
          </div>

          <div className={group}>
            <Link to="/settings" onClick={close} role="menuitem" className={item}>
              <span>偏好设置</span>
              <span className="flex items-center gap-0.5 text-small text-ink-soft/85">
                <Kbd>Ctrl</Kbd>
                <Kbd>,</Kbd>
              </span>
            </Link>
            <Link to="/settings?tab=sync" onClick={close} role="menuitem" className={item}>
              <span>云端与协作</span>
            </Link>
            <Link to="/settings?tab=data" onClick={close} role="menuitem" className={item}>
              <span>数据与备份</span>
            </Link>
          </div>

          <div className={group}>
            <Link to="/settings?tab=about" onClick={close} role="menuitem" className={item}>
              <span>关于墨稿</span>
            </Link>
          </div>

          {/* 退出单独一组：挨着普通项时手滑就退出，代价太大 */}
          <div className="mt-1 border-t border-line pt-1">
            <button
              type="button"
              role="menuitem"
              disabled={busy}
              onClick={() => void logout()}
              className="min-h-7 menu-item flex w-full items-center px-2 py-1.5 text-left text-accent"
            >
              {busy ? '退出中…' : '退出登录'}
            </button>
          </div>
        </>
      )}
    </Popover>
  )
}
