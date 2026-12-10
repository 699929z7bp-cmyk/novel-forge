import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Input } from '../components/ui'
import { toast } from '../lib/toast'
import { lastUsername, readSettings, register, restoreAll, signin, signout } from '../lib/sync'
import { useApp } from '../store/app'
import { syncNow } from '../lib/autosync'
import { exportBackup } from '../lib/backup'
import { clearLibrary, db } from '../db/db'

type Mode = 'signin' | 'signup'

/**
 * 注册登录页（#/login）。
 * 只收用户名和密码；密码在本机派生成哈希再发出，明文不离开。
 * 登录成功后把账号云端的书全部载入，然后进总览。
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
  /** 本机这份缓存归别的账号：登进来先问一句，别偷偷搬也别偷偷删 */
  const [switchTo, setSwitchTo] = useState<{ who: string; prev: string; count: number } | null>(null)

  /** 登录/注册之后紧接着把账号云端的书全部载入 */
  const bringBack = async () => {
    try {
      const r = await restoreAll()
      if (r.total === 0) {
        toast('这个账号云端还没有书，登录后建一本就会自动存上去', 'info')
      } else {
        toast(`已从云端载入 ${r.total} 本，共应用 ${r.applied} 条数据`, 'ok')
      }
    } catch (e) {
      toast(`登录成功，但读取云端书库时出错：${e instanceof Error ? e.message : '未知错误'}`, 'error')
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
      let prev = ''
      try {
        prev = localStorage.getItem('nf:lib-owner') ?? ''
      } catch {
        prev = ''
      }
      const localCount = await db.projects.count()
      if (localCount > 0 && prev !== r.username) {
        setSwitchTo({ who: r.username, prev: prev || '这台设备上更早的数据', count: localCount })
        return
      }
      await finishLogin(r.username)
    } catch (e) {
      const text = e instanceof Error ? e.message : '出错了，稍后再试'
      setErr(text)
    } finally {
      setBusy(false)
    }
  }

  /** 真正落地一次登录：可选先把本机缓存清掉，再从云端载入 */
  const finishLogin = async (name: string, wipe = false) => {
    setBusy(true)
    try {
      if (wipe) {
        try {
          const file = await exportBackup(`墨稿-${name}-接手前备份`)
          toast(`本机旧数据已下载：${file}`, 'ok')
        } catch {
          /* 备份失败也继续：云端那份才是正本 */
        }
        await clearLibrary()
      }
      try {
        localStorage.setItem('nf:lib-owner', name)
      } catch {
        /* 存不住不影响使用 */
      }
      await bringBack()
      // 刚登录：让自动同步立刻开始盯本机遗留的书和后续改动
      syncNow()
      const first = await db.projects.orderBy('updatedAt').reverse().first()
      setCurrentProject(first?.id ?? null)
      setSwitchTo(null)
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
      toast('已退出登录；书都在云端，重新登录就回来', 'ok')
    } finally {
      setBusy(false)
    }
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) void submit()
  }

  const label = 'mb-1.5 block text-[11px] font-medium tracking-wide text-ink-soft'

  return (
    <div className="relative min-h-screen overflow-hidden bg-paper text-ink">
      {/* 背景那一笔「墨」，只在宽屏出现，压得很淡 */}
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-40 -left-24 hidden select-none text-[340px] font-semibold leading-none text-ink/[0.035] lg:block"
      >
        墨
      </div>
      <div
        aria-hidden
        className="pointer-events-none absolute -right-32 -bottom-24 hidden h-[420px] w-[420px] rounded-full bg-brand/[0.06] blur-3xl lg:block"
      />

      <div className="relative mx-auto grid min-h-screen w-full max-w-[1120px] items-center gap-10 px-5 py-10 lg:grid-cols-[1fr_420px] lg:gap-16 lg:px-10">
        {/* 左：品牌 */}
        <div className="hidden lg:block">
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 place-items-center rounded-[14px] border border-brand/25 bg-brand/10 text-[19px] font-semibold text-brand">
              墨
            </span>
            <span className="text-[12px] tracking-[0.32em] text-ink-soft/80">M O G A O</span>
          </div>

          <h1 className="mt-12 text-[46px] font-semibold leading-none tracking-[0.04em]">墨稿</h1>
          <div className="mt-6 h-px w-14 bg-brand/60" />
          <p className="mt-6 text-[13px] leading-7 text-ink-soft">
            长篇小说的写作台。
            <br />
            从选题、设定到成稿，九个阶段在同一张桌上。
          </p>
        </div>

        {/* 右：表单 */}
        <div className="mx-auto w-full max-w-[420px] lg:mx-0">
          <div className="mb-7 flex items-center gap-3 lg:hidden">
            <span className="grid h-10 w-10 place-items-center rounded-xl border border-brand/25 bg-brand/10 text-[17px] font-semibold text-brand">
              墨
            </span>
            <div>
              <div className="text-[16px] font-semibold leading-tight">墨稿</div>
              <div className="mt-0.5 text-[11px] text-ink-soft/85">长篇小说的写作台</div>
            </div>
          </div>

          <div className="overflow-hidden rounded-[22px] border border-line bg-surface shadow-[0_18px_50px_-30px_rgba(31,29,26,0.45)]">
            {signed ? (
              <div className="p-7">
                <div className="text-[11px] tracking-[0.18em] text-ink-soft/80">已登录</div>
                <div className="mt-4 flex items-center gap-3">
                  <span className="grid h-11 w-11 place-items-center rounded-full bg-brand/12 text-[15px] font-semibold text-brand">
                    {(who || '墨').slice(0, 1)}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-[17px] font-semibold">{who || '这个账号'}</div>
                    <div className="mt-0.5 text-[11px] text-ink-soft/85">云端已连接</div>
                  </div>
                </div>

                <div className="mt-6 grid gap-2">
                  <button
                    type="button"
                    onClick={() => navigate('/overview')}
                    className="h-11 w-full rounded-xl bg-brand text-[13px] font-medium text-paper transition-[background-color,box-shadow,transform] hover:bg-brand-deep hover:shadow-[0_10px_24px_-14px_rgba(15,107,98,0.8)]"
                  >
                    进入工作台
                  </button>
                  <button
                    type="button"
                    onClick={logout}
                    disabled={busy}
                    className="h-11 w-full rounded-xl border border-line text-[13px] text-ink-soft transition-colors hover:border-brand/40 hover:text-ink disabled:opacity-50"
                  >
                    {busy ? '退出中…' : '退出登录'}
                  </button>
                </div>

                <div className="mt-6 border-t border-line pt-4 text-[11px] leading-relaxed text-ink-soft/85">
                  想换账号：先退出，再用另一个用户名登录。换过去看到的，是那个账号云端自己的书。
                </div>
              </div>
            ) : (
              <div className="p-7">
                {/* 登录 / 注册 */}
                <div className="relative grid grid-cols-2 rounded-full border border-line bg-paper/80 p-1">
                  {(['signin', 'signup'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setMode(m)
                        setErr('')
                      }}
                      className={`h-9 rounded-full text-[13px] transition-[color,background-color,box-shadow] ${
                        mode === m
                          ? 'bg-surface font-medium text-ink shadow-[0_1px_6px_-2px_rgba(31,29,26,0.35)]'
                          : 'text-ink-soft/85 hover:text-ink'
                      }`}
                    >
                      {m === 'signin' ? '登录' : '注册'}
                    </button>
                  ))}
                </div>

                <div className="mt-6">
                  <label className={label} htmlFor="nf-user">
                    用户名
                  </label>
                  <Input
                    id="nf-user"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    onKeyDown={onKey}
                    placeholder="2–20 位，字母、数字、下划线或汉字"
                    autoComplete="username"
                    autoFocus
                    spellCheck={false}
                    className="h-11 rounded-xl"
                  />
                </div>

                <div className="mt-4">
                  <div className="mb-1.5 flex items-baseline justify-between">
                    <label className="text-[11px] font-medium tracking-wide text-ink-soft" htmlFor="nf-pass">
                      密码
                    </label>
                    <button
                      type="button"
                      onClick={() => setShow((v) => !v)}
                      className="text-[10px] text-ink-soft/70 transition-colors hover:text-brand"
                    >
                      {show ? '隐藏' : '显示'}
                    </button>
                  </div>
                  <Input
                    id="nf-pass"
                    type={show ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onKeyDown={onKey}
                    placeholder="至少 6 位"
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    className="h-11 rounded-xl"
                  />
                </div>

                {mode === 'signup' && (
                  <div className="mt-4">
                    <label className={label} htmlFor="nf-pass2">
                      再输一次密码
                    </label>
                    <Input
                      id="nf-pass2"
                      type={show ? 'text' : 'password'}
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                      onKeyDown={onKey}
                      placeholder="确认一遍，免手滑"
                      autoComplete="new-password"
                      className="h-11 rounded-xl"
                    />
                  </div>
                )}

                {err && (
                  <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[11px] leading-relaxed text-red-700">
                    {err}
                  </div>
                )}

                <button
                  type="button"
                  onClick={submit}
                  disabled={busy}
                  className="mt-6 h-11 w-full rounded-xl bg-brand text-[13px] font-medium text-paper transition-[background-color,box-shadow,transform] hover:bg-brand-deep hover:shadow-[0_12px_28px_-14px_rgba(15,107,98,0.85)] active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {busy ? (mode === 'signup' ? '正在建账号…' : '正在登录…') : mode === 'signup' ? '注册并进入' : '登录'}
                </button>

                <div className="mt-5 flex justify-center gap-4 text-[10px] text-ink-soft/85">
                  <button type="button" className="underline-offset-2 hover:text-brand hover:underline" onClick={() => navigate('/privacy')}>
                    隐私政策
                  </button>
                  <button type="button" className="underline-offset-2 hover:text-brand hover:underline" onClick={() => navigate('/terms')}>
                    用户协议
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {switchTo && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4">
          <div className="w-full max-w-[440px] rounded-2xl border border-line bg-surface p-5 shadow-xl">
            <div className="text-sm font-semibold">这台设备上还留着别的账号的书</div>
            <p className="mt-2 text-[11px] leading-relaxed text-ink-soft">
              缓存里是「{switchTo.prev}」的 {switchTo.count} 本书。你要登录的「{switchTo.who}」
              只显示自己云端的书：清掉本机缓存最干净，云端那份不受影响（清之前会自动下载一份 JSON 备用）。
            </p>
            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => void finishLogin(switchTo.who, true)}
                disabled={busy}
                className="h-10 rounded-xl bg-brand text-[12px] font-medium text-paper transition-[background-color,box-shadow] hover:bg-brand-deep disabled:opacity-60"
              >
                清掉本机缓存，只看云端
              </button>
              <button
                type="button"
                onClick={() => void finishLogin(switchTo.who, false)}
                disabled={busy}
                className="h-10 rounded-xl border border-line text-[12px] text-ink-soft transition-colors hover:text-ink disabled:opacity-60"
              >
                先留着本机的书，直接进入
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
