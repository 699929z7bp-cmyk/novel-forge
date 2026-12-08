import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Btn, Input } from '../components/ui'
import { toast } from '../lib/toast'
import { lastUsername, readSettings, register, restoreAll, signin, signout } from '../lib/sync'
import { useApp } from '../store/app'

/** 「先不登录，只在本机写」记一笔：下次打开就别再把人拦在这儿了 */
const GUEST_KEY = 'nf:guest'

type Mode = 'signin' | 'signup'

/**
 * 独立的注册登录页（#/login）。
 * 只收用户名和密码：不填邮箱、不收验证码。密码在本机派生成哈希再发出，
 * 明文永远不出这台电脑；同一账号在任何电脑上算出的哈希一致，所以换机能对上人。
 * 登录成功顺手把账号里的书搬回本机，然后进总览。
 */
export function AuthPage() {
  const navigate = useNavigate()
  const setCurrentProject = useApp((s) => s.setCurrentProject)
  const [mode, setMode] = useState<Mode>('signin')
  const [username, setUsername] = useState(() => lastUsername())
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [signed, setSigned] = useState(() => !!readSettings())
  const [who, setWho] = useState(() => lastUsername())
  const goWorkbench = () => {
    try {
      localStorage.setItem(GUEST_KEY, '1')
    } catch {
      /* 存不住也无所谓，只是下次还会再问一遍 */
    }
    navigate('/overview')
  }

  /** 登录/注册之后紧接着把账号里的书搬回本机 —— 换电脑时这一步就是「数据都回来了」 */
  const bringBack = async () => {
    try {
      const r = await restoreAll()
      if (r.total === 0) {
        toast('这个账号云端还没有书，进去先建一本', 'info')
      } else {
        toast(`账号里共 ${r.total} 本：新落到本机 ${r.created} 本，应用 ${r.applied} 条数据`, 'ok')
      }
    } catch (e) {
      toast(`登录成功，但把书拉回本机时出错：${e instanceof Error ? e.message : '未知错误'}`, 'error')
    }
  }

  const submit = async () => {
    if (busy) return
    setErr('')
    const name = username.trim()
    if (name.length < 2) {
      setErr('用户名至少 2 个字')
      return
    }
    if (password.length < 6) {
      setErr('密码至少 6 位')
      return
    }
    if (mode === 'signup' && password !== confirm) {
      setErr('两次输入的密码不一样')
      return
    }
    setBusy(true)
    try {
      const r = mode === 'signup' ? await register(name, password) : await signin(name, password)
      setSigned(true)
      setWho(r.username)
      setPassword('')
      setConfirm('')
      try {
        localStorage.removeItem(GUEST_KEY)
      } catch {
        /* 同上 */
      }
      await bringBack()
      setCurrentProject(null)
      navigate('/overview')
    } catch (e) {
      const text = e instanceof Error ? e.message : '出错了，稍后再试'
      setErr(text)
    } finally {
      setBusy(false)
    }
  }

  const logout = async () => {
    setBusy(true)
    try {
      await signout()
      setSigned(false)
      setWho('')
      setErr('')
      toast('已退出，本机数据不受影响', 'ok')
    } finally {
      setBusy(false)
    }
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) void submit()
  }

  return (
    <div className="flex min-h-screen flex-col bg-paper px-4 py-8 text-ink">
      <div className="mx-auto flex w-full max-w-[440px] flex-1 flex-col justify-center">
        <div className="mb-6 flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand/12 text-[15px] font-semibold text-brand">坊</span>
          <div className="min-w-0">
            <div className="text-[17px] font-semibold leading-tight">小说工坊</div>
            <div className="mt-0.5 text-[11px] text-ink-soft">登录后换任何一台电脑都能接着写</div>
          </div>
        </div>

        {
          <div className="rounded-2xl border border-line bg-surface p-5 shadow-sm">
            {signed ? (
              <div>
                <div className="text-[13px] text-ink-soft">已经登着</div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-[19px] font-semibold">{who || '这个账号'}</span>
                  <span className="text-[11px] text-ink-soft/85">云端已连接</span>
                </div>
                <div className="mt-4 flex gap-2">
                  <Btn variant="primary" className="flex-1" onClick={() => navigate('/overview')}>
                    进入工作台
                  </Btn>
                  <Btn variant="outline" onClick={logout} disabled={busy}>
                    {busy ? '退出中…' : '退出登录'}
                  </Btn>
                </div>
                <div className="mt-4 border-t border-line pt-3 text-[11px] leading-relaxed text-ink-soft/85">
                  想换账号：先退出，再用另一个用户名登录。本机已有的书不会被删。
                </div>
              </div>
            ) : (
              <>
                <div className="mb-4 grid grid-cols-2 gap-1 rounded-lg bg-paper/70 p-1">
                  {(['signin', 'signup'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setMode(m)
                        setErr('')
                      }}
                      className={`h-8 rounded-md text-[13px] transition-[color,background-color,border-color,box-shadow] ${
                        mode === m ? 'bg-surface font-medium text-ink shadow-sm' : 'text-ink-soft'
                      }`}
                    >
                      {m === 'signin' ? '登录' : '注册'}
                    </button>
                  ))}
                </div>

                <label className="mb-1 block text-[11px] text-ink-soft">用户名</label>
                <Input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  onKeyDown={onKey}
                  placeholder="2–20 位，字母、数字、下划线或汉字"
                  autoComplete="username"
                  autoFocus
                  spellCheck={false}
                  className="h-10"
                />

                <label className="mb-1 mt-3 block text-[11px] text-ink-soft">密码</label>
                <div className="relative">
                  <Input
                    type={show ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onKeyDown={onKey}
                    placeholder="至少 6 位"
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    className="h-10 pr-14"
                  />
                  <button
                    type="button"
                    onClick={() => setShow((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-1.5 py-1 text-[10px] text-ink-soft/85 hover:text-ink"
                  >
                    {show ? '隐藏' : '显示'}
                  </button>
                </div>

                {mode === 'signup' && (
                  <>
                    <label className="mb-1 mt-3 block text-[11px] text-ink-soft">再输一次密码</label>
                    <Input
                      type={show ? 'text' : 'password'}
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                      onKeyDown={onKey}
                      placeholder="怕手滑打错"
                      autoComplete="new-password"
                      className="h-10"
                    />
                  </>
                )}

                {err && <div className="mt-3 rounded-md bg-red-50 px-3 py-2 text-[11px] leading-relaxed text-red-700">{err}</div>}

                <Btn variant="primary" className="mt-4 h-10 w-full" onClick={submit} disabled={busy}>
                  {busy ? (mode === 'signup' ? '正在建账号…' : '正在登录…') : mode === 'signup' ? '注册并进入' : '登录'}
                </Btn>

                <div className="mt-3 text-[10px] leading-relaxed text-ink-soft/85">
                  只用用户名和密码，不填邮箱、不收验证码。密码在本机算成哈希再发出去，明文不离开这台电脑。
                </div>

                <div className="mt-4 border-t border-line pt-3 text-center">
                  <button type="button" onClick={goWorkbench} className="text-[11px] text-ink-soft underline-offset-2 hover:text-ink hover:underline">
                    先不登录，只在本机写
                  </button>
                </div>
              </>
            )}
          </div>
        }

        <div className="mt-4 text-center text-[10px] leading-relaxed text-ink-soft/85">
          不登录：书只存在这台电脑的浏览器里，清缓存就没了。<br />
          登录：书存在云端，换电脑用同一个账号登进来就自动回来。
        </div>
      </div>
    </div>
  )
}
