import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { signout } from '../lib/sync'
import { toast } from '../lib/toast'
import { notifyAuthChanged, useAuth } from '../lib/useAuth'
import { Popover } from './Popover'
import { Kbd } from './ui'

/**
 * 顶栏账号入口：已登录显示昵称头像，未登录显示本机入口。
 *
 * 菜单不做成「只有三个设置项」：套餐、邀请、备份、帮助、快捷键都在这里，
 * 因为顶栏是用户唯一一定会看到的地方，把收费和支持藏进设置页三层，
 * 等于没有。退出链路仍复用 signout，不在这里新写登录 / 注销。
 */
export function AccountMenu() {
  const { signed, who } = useAuth()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const display = who || '账号'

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
      offset="mt-1.5"
      label="账号菜单"
      panelClassName="w-[236px] overflow-hidden p-1.5"
      trigger={({ open, toggle }) => (
        <button
          type="button"
          onClick={toggle}
          aria-haspopup="menu"
          aria-expanded={open}
          title={signed ? `账号：${display}` : __SINGLE_FILE__ ? '离线单文件版：数据只在这台电脑' : '未登录，当前只在本机'}
          className="tap inline-flex h-7 items-center gap-1.5 rounded-md px-1 text-xs leading-none text-ink-soft transition-colors hover:text-ink hover-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/60"
        >
          <span
            className={`grid h-5 w-5 place-items-center rounded-full text-xs font-semibold ${
              signed ? 'bg-brand text-surface' : 'bg-line text-ink-soft/85'
            }`}
            aria-hidden
          >
            {signed ? initial : '·'}
          </span>
          <span className="hidden max-w-[88px] truncate sm:inline">{signed ? display : __SINGLE_FILE__ ? '离线' : '本机'}</span>
        </button>
      )}
    >
      {(close) => (
        <>
          <div className="px-2 pb-1 pt-1.5">
            <div className="text-xs tracking-[0.12em] text-ink-soft/85">{signed ? '已登录' : __SINGLE_FILE__ ? '离线单文件' : '未登录'}</div>
            <div className="mt-0.5 truncate text-body font-medium">
              {signed ? display : __SINGLE_FILE__ ? '数据只在这台电脑的浏览器里' : '改动只保存在这台设备'}
            </div>
          </div>

          {signed ? (
            <>
              <div className={group}>
                <Link to="/settings?tab=plan" onClick={close} role="menuitem" className={item}>
                  <span>套餐与用量</span>
                </Link>
                <Link to="/settings?tab=sync" onClick={close} role="menuitem" className={item}>
                  <span>邀请成员</span>
                </Link>
                <Link to="/settings?tab=data" onClick={close} role="menuitem" className={item}>
                  <span>数据与备份</span>
                </Link>
              </div>

              <div className={group}>
                <Link to="/settings" onClick={close} role="menuitem" className={item}>
                  <span>偏好设置</span>
                  <span className="flex items-center gap-0.5 text-xs text-ink-soft/80">
                    <Kbd>Ctrl</Kbd>
                    <Kbd>,</Kbd>
                  </span>
                </Link>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    close()
                    window.dispatchEvent(new Event('nf:help'))
                  }}
                  className={item}
                >
                  <span>键盘快捷键</span>
                  <Kbd>?</Kbd>
                </button>
                <Link to="/settings?tab=about" onClick={close} role="menuitem" className={item}>
                  <span>帮助与反馈</span>
                </Link>
              </div>

              <div className={group}>
                <Link to="/settings?tab=account" onClick={close} role="menuitem" className={item}>
                  <span>账号与安全</span>
                </Link>
              </div>

              {/* 退出单独一组：挨着普通项时手滑就退出，代价太大 */}
              <div className="mt-1 border-t border-line pt-1">
                <button
                  type="button"
                  role="menuitem"
                  disabled={busy}
                  onClick={() => void logout()}
                  className="menu-item flex w-full items-center px-2 py-1.5 text-left text-accent"
                >
                  {busy ? '退出中…' : '退出登录'}
                </button>
              </div>
            </>
          ) : __SINGLE_FILE__ ? (
            <div className={group}>
              <span className="block px-2 py-1.5 text-xs leading-relaxed text-ink-soft/85">
                离线版不连云端；换电脑时用「数据与备份」里的整库导出
              </span>
              <Link to="/settings?tab=data" onClick={close} role="menuitem" className={item}>
                <span>数据与备份</span>
              </Link>
              <Link to="/settings" onClick={close} role="menuitem" className={item}>
                <span>偏好设置</span>
              </Link>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  close()
                  window.dispatchEvent(new Event('nf:help'))
                }}
                className={item}
              >
                <span>键盘快捷键</span>
                <Kbd>?</Kbd>
              </button>
              <Link to="/settings?tab=about" onClick={close} role="menuitem" className={item}>
                <span>帮助与反馈</span>
              </Link>
            </div>
          ) : (
            <div className={group}>
              <Link to="/login" onClick={close} role="menuitem" className={item}>
                <span>登录或同步到云端</span>
              </Link>
              <Link to="/settings?tab=plan" onClick={close} role="menuitem" className={item}>
                <span>套餐与用量</span>
              </Link>
              <Link to="/settings?tab=data" onClick={close} role="menuitem" className={item}>
                <span>数据与备份</span>
              </Link>
              <Link to="/settings" onClick={close} role="menuitem" className={item}>
                <span>偏好设置</span>
                <span className="flex items-center gap-0.5 text-xs text-ink-soft/80">
                  <Kbd>Ctrl</Kbd>
                  <Kbd>,</Kbd>
                </span>
              </Link>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  close()
                  window.dispatchEvent(new Event('nf:help'))
                }}
                className={item}
              >
                <span>键盘快捷键</span>
                <Kbd>?</Kbd>
              </button>
              <Link to="/settings?tab=about" onClick={close} role="menuitem" className={item}>
                <span>帮助与反馈</span>
              </Link>
            </div>
          )}
        </>
      )}
    </Popover>
  )
}
