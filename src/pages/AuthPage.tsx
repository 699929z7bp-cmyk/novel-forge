import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Input } from '../components/ui'
import { toast } from '../lib/toast'
import {
  askPasswordReset,
  bindEmail,
  lastUsername,
  readSettings,
  register,
  resetPassword,
  restoreAll,
  signin,
  signout,
} from '../lib/sync'
import { useApp } from '../store/app'
import { syncNow } from '../lib/autosync'
import { restorePlanFromCloud } from '../lib/licenseRestore'
import { exportBackup } from '../lib/backup'
import { backupThenClear } from '../lib/authWipe'
import { clearLibrary, db } from '../db/db'
import { projectsByRecent } from '../db/queries'

type Mode = 'signin' | 'signup' | 'reset'

/**
 * 本机运维开关：找回密码时是否把服务端回传的验证码直接显示出来。
 * 正式包默认关闭，走界面上「联系服务方」的兜底路径，不暴露开发后门；
 * 本机需要自助找回时，构建/启动前设 VITE_OPS_RESET_CODE=1 再开启。
 */
const SHOW_OPS_RESET_CODE = import.meta.env.VITE_OPS_RESET_CODE === '1'

/**
 * 注册登录页（#/login）。
 * 只收用户名和密码；密码在本机派生成哈希再发出，明文不离开。
 * 登录成功后把账号云端的书全部载入，然后进总览。
 */
export function AuthPage() {
  const navigate = useNavigate()
  const setCurrentProject = useApp((s) => s.setCurrentProject)
  const [mode, setMode] = useState<Mode>('signin')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  /** 注册时可选填：不填也能用，但忘了密码就找不回来，界面上会写清楚 */
  const [email, setEmail] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  /** 表单校验错误集中收集，一次看清；err 只放服务端/网络错误 */
  const [fieldErrors, setFieldErrors] = useState<string[]>([])
  /** 找回密码：验证码、新密码、发信通道 */
  const [code, setCode] = useState('')
  const [newPw, setNewPw] = useState('')
  const [newPw2, setNewPw2] = useState('')
  const [channel, setChannel] = useState<'mail' | 'none' | ''>('')
  const [sent, setSent] = useState(false)
  const [signed, setSigned] = useState(() => !!readSettings())
  const [who, setWho] = useState(() => lastUsername())
  /** 本机这份缓存归别的账号：登进来先问一句，别偷偷搬也别偷偷删 */
  const [switchTo, setSwitchTo] = useState<{ who: string; prev: string; count: number } | null>(null)
  /** 清库前的备份失败：留在弹窗里说清楚，并让用户改选「先留着本机的书」 */
  const [wipeErr, setWipeErr] = useState('')

  /** 登录/注册之后紧接着把账号云端的书全部载入 */
  const bringBack = async () => {
    try {
      const r = await restoreAll()
      if (r.total === 0) {
        toast('这个账号云端还没有书，登录后建一本就会自动存上去', 'info')
      } else {
        toast(`已从云端载入 ${r.total} 本，共应用 ${r.applied} 条数据`, 'ok')
      }
      if (r.failed.length > 0) {
        const names = r.failed.map((f) => f.title).join('、')
        toast(`${r.failed.length} 本没拉下来：${names}。其余书已载入，稍后可再点一次同步。`, 'error')
      }
    } catch (e) {
      toast(`登录成功，但读取云端书库时出错：${e instanceof Error ? e.message : '未知错误'}`, 'error')
    }
  }

  const submit = async () => {
    if (busy) return
    setErr('')
    const problems: string[] = []
    const name = username.trim()
    if (name.length < 2) problems.push('用户名至少 2 个字')
    if (password.length < 6) problems.push('密码至少 6 位')
    if (mode === 'signup' && password !== confirm) problems.push('两次输入的密码不一样')
    setFieldErrors(problems)
    if (problems.length > 0) return
    setBusy(true)
    try {
      const r = mode === 'signup' ? await register(name, password) : await signin(name, password)
      setSigned(true)
      setWho(r.username)
      setPassword('')
      setConfirm('')
      // 注册时填了邮箱就顺手绑上：这是以后唯一能找回密码的凭据
      const mail = email.trim()
      if (mode === 'signup' && mail) {
        try {
          await bindEmail(mail)
          toast('邮箱已绑定，忘记密码时可以用它重置', 'ok')
        } catch (e) {
          toast(`账号建好了，但邮箱没绑上：${e instanceof Error ? e.message : '稍后到设置里补'}`, 'error')
        }
      }
      if (r.restored) toast('这个账号之前注销过，登录已把它恢复', 'ok')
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
    setWipeErr('')
    try {
      if (wipe) {
        const r = await backupThenClear({ exportBackup, clearLibrary }, `墨稿-${name}-接手前备份`)
        if (!r.ok) {
          setWipeErr(r.message)
          toast(r.reason === 'backup_failed' ? '备份失败，已取消清库；本机旧稿还在' : '本机缓存没能清干净，旧书还在', 'error')
          return
        }
        toast(`本机旧数据已下载：${r.file}`, 'ok')
      }
      try {
        localStorage.setItem('nf:lib-owner', name)
      } catch {
        /* 存不住不影响使用 */
      }
      await bringBack()
      // 换账号登录：把新账号的授权档位写回本机展示层（权益页已隐藏，没人手动触发）
      void restorePlanFromCloud()
      // 刚登录：让自动同步立刻开始盯本机遗留的书和后续改动
      syncNow()
      const first = (await projectsByRecent())[0]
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
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      if (mode === 'reset') void submitReset()
      else void submit()
    }
  }

  /** 找回密码第一步：要验证码。服务端无论账号是否存在都回一样的形状，防用户名枚举 */
  const sendCode = async () => {
    if (busy) return
    setErr('')
    setFieldErrors([])
    if (username.trim().length < 2) {
      setFieldErrors(['先填用户名'])
      return
    }
    setBusy(true)
    try {
      const r = await askPasswordReset(username)
      setChannel(r.channel)
      setSent(true)
      setCode(r.code ?? '')
      if (r.code && SHOW_OPS_RESET_CODE) {
        toast(`本机运维模式：验证码 ${r.code}`, 'info')
      } else if (r.channel === 'mail') {
        toast('如果这个账号绑了邮箱，验证码几分钟内会到', 'ok')
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : '发送失败，稍后再试')
    } finally {
      setBusy(false)
    }
  }

  /** 找回密码第二步：验证码换新密码。成功后所有旧登录都失效，包括正在用的设备 */
  const submitReset = async () => {
    if (busy) return
    setErr('')
    setFieldErrors([])
    if (newPw !== newPw2) {
      setFieldErrors(['两次输入的新密码不一样'])
      return
    }
    setBusy(true)
    try {
      await resetPassword(username, code, newPw)
      toast('密码已重置，用新密码登录', 'ok')
      setMode('signin')
      setPassword('')
      setCode('')
      setNewPw('')
      setNewPw2('')
      setSent(false)
      setChannel('')
    } catch (e) {
      setErr(e instanceof Error ? e.message : '重置失败，稍后再试')
    } finally {
      setBusy(false)
    }
  }

  const label = 'mb-1.5 block text-small font-medium tracking-wide text-ink-soft'

  /** 所有校验错误集中到表单顶部一处，读屏也按「先汇总、后字段」的顺序 */
  const allErrors = [...fieldErrors, ...(err ? [err] : [])]
  const switchMode = (m: Mode) => {
    setMode(m)
    setErr('')
    setFieldErrors([])
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-paper text-ink">
      {/* 背景那一笔「墨」，只在宽屏出现，压得很淡 */}
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-40 -left-24 hidden select-none text-[340px] font-semibold leading-none text-ink/[0.035] md:block"
      >
        墨
      </div>
      <div
        aria-hidden
        className="pointer-events-none absolute -right-32 -bottom-24 hidden h-[420px] w-[420px] rounded-full bg-brand/[0.06] blur-3xl md:block"
      />

      <div className="relative mx-auto grid min-h-screen w-full max-w-[1120px] items-center gap-8 px-5 py-10 md:grid-cols-[1fr_420px] md:gap-10 md:px-8 lg:gap-16 lg:px-10">
        {/* 左：品牌（960px 起显示，桌面窗口不会再小下去） */}
        <div className="hidden md:block">
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 place-items-center rounded-[14px] border border-brand/25 bg-brand/10 text-[19px] font-semibold text-brand">
              墨
            </span>
            <span className="text-small tracking-[0.32em] text-ink-soft/80">M O G A O</span>
          </div>

          <h1 className="mt-8 text-[38px] font-semibold leading-none tracking-[0.04em] lg:mt-12 lg:text-[46px]">墨稿</h1>
          <div className="mt-5 h-px w-14 bg-brand/60 lg:mt-6" />
          <p className="mt-5 text-h3 leading-7 text-ink-soft lg:mt-6">
            长篇小说的写作台。
            <br />
            从选题、设定到成稿，九个阶段在同一张桌上。
          </p>
        </div>

        {/* 右：表单 */}
        <div className="mx-auto w-full max-w-[420px] lg:mx-0">

          <div className="overflow-hidden rounded-[22px] border border-line bg-surface shadow-[0_18px_50px_-30px_rgba(31,29,26,0.45)]">
            {signed ? (
              <div className="p-7">
                <div className="text-small tracking-[0.18em] text-ink-soft/80">已登录</div>
                <div className="mt-4 flex items-center gap-3">
                  <span className="grid h-11 w-11 place-items-center rounded-full bg-brand/12 text-h2 font-semibold text-brand">
                    {(who || '墨').slice(0, 1)}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-[17px] font-semibold">{who || '这个账号'}</div>
                    <div className="mt-0.5 text-small text-ink-soft/85">云端已连接</div>
                  </div>
                </div>

                <div className="mt-6 grid gap-2">
                  <button
                    type="button"
                    onClick={() => navigate('/overview')}
                    className="h-11 w-full rounded-xl bg-brand text-body font-medium text-paper transition-[background-color,box-shadow,transform] hover:bg-brand-deep hover:shadow-[0_10px_24px_-14px_rgba(15,107,98,0.8)]"
                  >
                    进入工作台
                  </button>
                  <button
                    type="button"
                    onClick={logout}
                    disabled={busy}
                    className="h-11 w-full rounded-xl border border-line text-h3 text-ink-soft transition-colors hover:border-brand/40 hover:text-ink disabled:opacity-50"
                  >
                    {busy ? '退出中…' : '退出登录'}
                  </button>
                </div>

                <div className="mt-6 border-t border-line pt-4 text-small leading-relaxed text-ink-soft/85">
                  想换账号：先退出，再用另一个用户名登录。换过去看到的，是那个账号云端自己的书。
                </div>
              </div>
            ) : (
              <div className="p-7">
                {allErrors.length > 0 && (
                  <div
                    role="alert"
                    aria-live="assertive"
                    className="mb-5 rounded-xl border border-danger-line bg-danger-bg px-3.5 py-3 text-small leading-relaxed text-danger-ink"
                  >
                    <div className="mb-1 font-semibold">
                      {allErrors.length > 1 ? `请先看这几处（共 ${allErrors.length} 条）：` : '请先处理这一处：'}
                    </div>
                    <ul className="ml-4 list-disc space-y-0.5">
                      {allErrors.map((e, i) => (
                        <li key={i}>{e}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {mode === 'reset' ? (
                  <div>
                    <div className="flex items-baseline justify-between">
                      <div className="text-h2 font-semibold">找回密码</div>
                      <button
                        type="button"
                        onClick={() => switchMode('signin')}
                        className="text-small text-ink-soft/85 transition-colors hover:text-brand"
                      >
                        返回登录
                      </button>
                    </div>
                    <p className="mt-2 text-small leading-relaxed text-ink-soft">
                      填用户名，给绑定邮箱发 6 位验证码。没绑邮箱收不到 —— 那就只能用「绑定过邮箱的那台设备」登录后在设置里补绑。
                    </p>

                    <div className="mt-5">
                      <label className={label} htmlFor="nf-reset-user">
                        用户名
                      </label>
                      <div className="flex gap-2">
                        <Input
                          id="nf-reset-user"
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                          placeholder="注册时用的用户名"
                          autoComplete="username"
                          spellCheck={false}
                          className="h-11 flex-1 rounded-xl"
                        />
                        <button
                          type="button"
                          onClick={() => void sendCode()}
                          disabled={busy}
                          className="h-11 shrink-0 rounded-xl border border-line px-3.5 text-h3 text-ink-soft transition-colors hover:border-brand/40 hover:text-ink disabled:opacity-50"
                        >
                          {sent ? '重新发送' : '发送验证码'}
                        </button>
                      </div>
                    </div>

                    {sent && channel === 'none' && (
                      <div className="mt-3 rounded-xl border border-warn-line bg-warn-bg px-3.5 py-2.5 text-small leading-relaxed text-warn-ink">
                        验证码邮件暂时发不出去，请联系服务方开通邮件通知后再试。
                      </div>
                    )}
                    {sent && channel === 'mail' && (
                      <div className="mt-3 text-small leading-relaxed text-ink-soft/85">
                        如果这个账号绑了邮箱，验证码会在几分钟内到达。收不到先看垃圾邮件。
                      </div>
                    )}

                    <div className="mt-4">
                      <label className={label} htmlFor="nf-reset-code">
                        验证码
                      </label>
                      <Input
                        id="nf-reset-code"
                        value={code}
                        onChange={(e) => setCode(e.target.value)}
                        onKeyDown={onKey}
                        placeholder="6 位数字"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        className="h-11 rounded-xl tracking-[0.3em]"
                      />
                    </div>

                    <div className="mt-4">
                      <label className={label} htmlFor="nf-reset-pw">
                        新密码
                      </label>
                      <Input
                        id="nf-reset-pw"
                        type={show ? 'text' : 'password'}
                        value={newPw}
                        onChange={(e) => setNewPw(e.target.value)}
                        placeholder="至少 6 位"
                        autoComplete="new-password"
                        className="h-11 rounded-xl"
                      />
                    </div>

                    <div className="mt-4">
                      <label className={label} htmlFor="nf-reset-pw2">
                        再输一次新密码
                      </label>
                      <Input
                        id="nf-reset-pw2"
                        type={show ? 'text' : 'password'}
                        value={newPw2}
                        onChange={(e) => setNewPw2(e.target.value)}
                        onKeyDown={onKey}
                        placeholder="确认一遍，免手滑"
                        autoComplete="new-password"
                        className="h-11 rounded-xl"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => void submitReset()}
                      disabled={busy}
                      className="mt-6 h-11 w-full rounded-xl bg-brand text-body font-medium text-paper transition-[background-color,box-shadow,transform] hover:bg-brand-deep hover:shadow-[0_12px_28px_-14px_rgba(0,0,0,0.32)] active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {busy ? '提交中…' : '重置密码'}
                    </button>
                  </div>
                ) : (
                <>
                {/* 登录 / 注册 */}
                <div className="relative grid grid-cols-2 rounded-full border border-line bg-paper/80 p-1">
                  {(['signin', 'signup'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => switchMode(m)}
                      className={`h-9 rounded-full text-h3 transition-[color,background-color,box-shadow] ${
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
                    <label className="text-small font-medium tracking-wide text-ink-soft" htmlFor="nf-pass">
                      密码
                    </label>
                    <button
                      type="button"
                      onClick={() => setShow((v) => !v)}
                      className="text-small text-ink-soft/70 transition-colors hover:text-brand"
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

                {mode === 'signin' && (
                  <div className="mt-2 text-right">
                    <button
                      type="button"
                      onClick={() => switchMode('reset')}
                      className="text-small text-ink-soft/85 underline-offset-2 transition-colors hover:text-brand hover:underline"
                    >
                      忘记密码？
                    </button>
                  </div>
                )}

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

                {mode === 'signup' && (
                  <div className="mt-4">
                    <label className={label} htmlFor="nf-email">
                      邮箱<span className="ml-1 font-normal text-ink-soft/70">（可选，忘了密码只能靠它）</span>
                    </label>
                    <Input
                      id="nf-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      onKeyDown={onKey}
                      placeholder="you@example.com"
                      autoComplete="email"
                      spellCheck={false}
                      className="h-11 rounded-xl"
                    />
                  </div>
                )}

                <button
                  type="button"
                  onClick={submit}
                  disabled={busy}
                  className="mt-6 h-11 w-full rounded-xl bg-brand text-body font-medium text-paper transition-[background-color,box-shadow,transform] hover:bg-brand-deep hover:shadow-[0_12px_28px_-14px_rgba(0,0,0,0.32)] active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {busy ? (mode === 'signup' ? '正在建账号…' : '正在登录…') : mode === 'signup' ? '注册并进入' : '登录'}
                </button>

                <div className="mt-5 flex justify-center gap-4 text-small text-ink-soft/85">
                  <button type="button" className="underline-offset-2 hover:text-brand hover:underline" onClick={() => navigate('/privacy')}>
                    隐私政策
                  </button>
                  <button type="button" className="underline-offset-2 hover:text-brand hover:underline" onClick={() => navigate('/terms')}>
                    用户协议
                  </button>
                </div>
                </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {switchTo && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4">
          <div className="w-full max-w-[440px] rounded-2xl border border-line bg-surface p-5 shadow-xl">
            <div className="text-sm font-semibold">这台设备上还留着别的账号的书</div>
            <p className="mt-2 text-small leading-relaxed text-ink-soft">
              缓存里是「{switchTo.prev}」的 {switchTo.count} 本书。你要登录的「{switchTo.who}」
              只显示自己云端的书：清掉本机缓存最干净，云端那份不受影响（清之前会自动下载一份 JSON 备用）。
            </p>
            {wipeErr && (
              <p role="alert" className="mt-2 rounded-lg border border-danger-line bg-danger-bg px-3 py-2 text-small leading-relaxed text-danger-ink">
                {wipeErr}
              </p>
            )}
            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => void finishLogin(switchTo.who, true)}
                disabled={busy}
                className="h-10 rounded-xl bg-brand text-small font-medium text-paper transition-[background-color,box-shadow] hover:bg-brand-deep disabled:opacity-60"
              >
                清掉本机缓存，只看云端
              </button>
              <button
                type="button"
                onClick={() => void finishLogin(switchTo.who, false)}
                disabled={busy}
                className="h-10 rounded-xl border border-line text-small text-ink-soft transition-colors hover:text-ink disabled:opacity-60"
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
