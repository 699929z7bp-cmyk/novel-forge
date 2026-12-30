import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Badge, Btn, Checkbox, Input, Section } from '../ui'
import { bindEmail, changePassword, deleteAccount, me, wipeLocalData } from '../../lib/sync'
import { CloudError } from '../../lib/cloud'
import { toast } from '../../lib/toast'

/**
 * 账号页的两块（2026-12-30 D-8）：邮箱并进「当前账号」卡，改密码与注销并成一张「账号安全」卡。
 *
 * 原来账号页是 5 张卡（当前账号 / 邮箱 / 修改密码 / 注销账号 / 权益），一屏四五个标题，
 * 读起来像设置清单而不是「我这个账号现在什么状态」；现在 3 张：
 * 当前账号（含邮箱）→ 账号安全（改密码 + 危险区注销）→ 权益与席位。
 *
 * 三条都真有服务端动作，不是摆样子：
 * - 改密码：服务端验原密码 + 作废其他设备令牌
 * - 邮箱：找回密码的唯一凭据，所以必须能看见「绑没绑」
 * - 注销：输用户名 + 验密码，服务端打删除时间戳，7 天内登录可撤销
 */

/** 邮箱：不单独占一张卡，塞在「当前账号」里当一行 */
export function EmailBlock({ signed }: { signed: boolean }) {
  const [mail, setMail] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!signed) return
    let alive = true
    void me()
      .then((m) => {
        if (!alive) return
        setMail(m.email)
        setDraft(m.email ?? '')
      })
      .catch(() => {
        /* 拿不到就当没绑：不影响改密与注销 */
      })
    return () => {
      alive = false
    }
  }, [signed])

  if (!signed) return null

  const save = async (value: string) => {
    setBusy(true)
    try {
      const saved = await bindEmail(value)
      setMail(saved)
      setDraft(saved ?? '')
      toast(saved ? '邮箱已保存，以后能用它找回密码' : '已解绑邮箱：这之后忘记密码就只能换账号了', saved ? 'ok' : 'info')
    } catch (e) {
      toast(e instanceof Error ? e.message : '保存失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-lg border border-line/70 bg-paper/50 px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-small">
        <span className="font-medium text-ink">邮箱</span>
        <Badge tone={mail ? 'brand' : 'muted'}>{mail ? '已绑定' : '未绑定'}</Badge>
        <span className="leading-relaxed text-ink-soft/85">
          只用来收「找回密码」的验证码，不发推广。没绑的话，忘记密码只能换账号。
        </span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Input
          type="email"
          aria-label="邮箱"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="you@example.com"
          autoComplete="email"
          spellCheck={false}
          className="h-9 max-w-[300px] flex-1"
        />
        <Btn variant="primary" size="sm" disabled={busy} onClick={() => void save(draft)}>
          {busy ? '保存中…' : mail ? '换绑' : '绑定'}
        </Btn>
        {mail && (
          <Btn variant="ghost" size="sm" disabled={busy} onClick={() => void save('')}>
            解绑
          </Btn>
        )}
      </div>
    </div>
  )
}

export function SecurityPanel({
  who,
  signed,
  onSignedOut,
}: {
  who: string
  signed: boolean
  onSignedOut: () => void
}) {
  const navigate = useNavigate()

  const [pw, setPw] = useState({ old: '', next: '', again: '' })
  const [pwBusy, setPwBusy] = useState(false)

  const [step, setStep] = useState<0 | 1 | 2>(0)
  const [ack, setAck] = useState(false)
  const [delUser, setDelUser] = useState('')
  const [delPw, setDelPw] = useState('')
  const [wipe, setWipe] = useState(false)
  const [delBusy, setDelBusy] = useState(false)

  if (!signed) {
    return (
      <div className="space-y-4">
        <Section title="先登录" desc="改密码、绑邮箱、注销都要先确认你是谁。">
          <Btn variant="primary" onClick={() => navigate('/login')}>
            去登录
          </Btn>
        </Section>
      </div>
    )
  }

  const savePw = async () => {
    if (pw.next !== pw.again) {
      toast('两次输入的新密码不一样', 'error')
      return
    }
    setPwBusy(true)
    try {
      const r = await changePassword(pw.old, pw.next)
      setPw({ old: '', next: '', again: '' })
      toast(
        r.revoked > 0 ? `密码已改，另外 ${r.revoked} 台设备被退出登录` : '密码已改，这台不用重登',
        'ok',
      )
    } catch (e) {
      toast(e instanceof Error ? e.message : '改密码失败', 'error')
    } finally {
      setPwBusy(false)
    }
  }

  const runDelete = async () => {
    setDelBusy(true)
    try {
      await deleteAccount(who, delPw)
      if (wipe) await wipeLocalData()
      onSignedOut()
      toast('账号已注销：7 天内用原密码登录可以撤销，本机缓存已按你的选择处理', 'ok')
      navigate('/login')
    } catch (e) {
      const msg = e instanceof CloudError ? e.message : e instanceof Error ? e.message : '注销失败'
      toast(msg, 'error')
    } finally {
      setDelBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <Section
        title="账号安全"
        desc="改密码与注销都在这张卡里。密码泄漏时，改密码是最快的止损动作；注销以前先去「数据与备份」导一份。"
      >
        <div className="space-y-4">
          <div>
            <div className="text-small font-semibold text-ink">修改密码</div>
            <div className="mt-0.5 text-small leading-relaxed text-ink-soft">
              要输一次原密码。改完其他设备会掉线，这台不用重登。
            </div>
            <div className="mt-2 grid max-w-[420px] gap-2">
              <Input
                type="password"
                value={pw.old}
                onChange={(e) => setPw({ ...pw, old: e.target.value })}
                aria-label="原密码"
                placeholder="原密码"
                autoComplete="current-password"
                className="h-9"
              />
              <Input
                type="password"
                value={pw.next}
                onChange={(e) => setPw({ ...pw, next: e.target.value })}
                aria-label="新密码（至少 6 位）"
                placeholder="新密码（至少 6 位）"
                autoComplete="new-password"
                className="h-9"
              />
              <Input
                type="password"
                value={pw.again}
                onChange={(e) => setPw({ ...pw, again: e.target.value })}
                aria-label="新密码再输一次"
                placeholder="新密码再输一次"
                autoComplete="new-password"
                className="h-9"
              />
              <div>
                <Btn variant="primary" size="sm" disabled={pwBusy} onClick={() => void savePw()}>
                  {pwBusy ? '提交中…' : '改密码'}
                </Btn>
              </div>
            </div>
          </div>

          <div className="border-t border-line/70 pt-3">
            <div className="text-small font-semibold text-danger-ink-strong">危险区 · 注销账号</div>
            <div className="mt-0.5 text-small leading-relaxed text-ink-soft">
              注销后账号立即停用、所有设备掉线；7 天内用原密码登录可以撤销。7 天后云端书库与本机缓存一起真正删除，无法恢复。
            </div>

            <div className="mt-2 space-y-3">
              {step === 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <Btn variant="danger" onClick={() => setStep(1)}>
                    开始注销
                  </Btn>
                  <span className="text-small text-ink-soft/85">建议先到「数据与备份」导出一份，注销后这里什么都不剩。</span>
                </div>
              )}

              {step === 1 && (
                <div className="space-y-3">
                  <div className="rounded-lg border border-warn-line bg-warn-bg/70 px-3 py-2 text-small leading-relaxed text-warn-ink">
                    第 1 步 / 共 2 步：确认你手上有备份，并输入用户名「{who}」。
                  </div>
                  <label className="flex cursor-pointer items-start gap-2 text-body">
                    <Checkbox className="mt-0.5" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                    <span>我已经导出过备份，明白 7 天后数据不可恢复</span>
                  </label>
                  <Input
                    aria-label="输入用户名确认"
                    value={delUser}
                    onChange={(e) => setDelUser(e.target.value)}
                    placeholder={`输入用户名 ${who}`}
                    autoComplete="off"
                    spellCheck={false}
                    className="h-9 max-w-[300px]"
                  />
                  <div className="flex flex-wrap gap-2">
                    <Btn
                      variant="outline"
                      disabled={!ack || delUser.trim() !== who}
                      onClick={() => setStep(2)}
                    >
                      下一步
                    </Btn>
                    <Btn variant="ghost" onClick={() => { setStep(0); setAck(false); setDelUser('') }}>
                      取消
                    </Btn>
                  </div>
                </div>
              )}

              {step === 2 && (
                <div className="space-y-3">
                  <div className="rounded-lg border border-danger-line bg-danger-bg/70 px-3 py-2 text-small leading-relaxed text-danger-ink-strong">
                    第 2 步 / 共 2 步：输入密码确认。点下去账号立刻停用，7 天内反悔还能登回来。
                  </div>
                  <Input
                    type="password"
                    aria-label="账号密码确认"
                    value={delPw}
                    onChange={(e) => setDelPw(e.target.value)}
                    placeholder="账号密码"
                    autoComplete="current-password"
                    className="h-9 max-w-[300px]"
                  />
                  {/* 危险项默认不勾：注销本来就能 7 天内反悔，没必要顺手把本机也烧掉 */}
                  <div className="space-y-1.5">
                    <div className="text-small leading-relaxed text-ink-soft">
                      注销后本机这些还在：书稿缓存、快照、外观设置。
                    </div>
                    <label className="flex cursor-pointer items-start gap-2 text-body">
                      <input
                        type="radio"
                        name="nf-wipe"
                        className="mt-1 h-3.5 w-3.5 accent-brand"
                        checked={!wipe}
                        onChange={() => setWipe(false)}
                      />
                      <span>保留（推荐：7 天内反悔，登录回来就能接着写）</span>
                    </label>
                    <label className="flex cursor-pointer items-start gap-2 text-body">
                      <input
                        type="radio"
                        name="nf-wipe"
                        className="mt-1 h-3.5 w-3.5 accent-brand"
                        checked={wipe}
                        onChange={() => setWipe(true)}
                      />
                      <span>一起清空（不可恢复）</span>
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Btn variant="danger" disabled={delBusy || delPw.length < 6} onClick={() => void runDelete()}>
                      {delBusy ? '注销中…' : '确认注销'}
                    </Btn>
                    <Btn variant="ghost" onClick={() => { setStep(0); setDelPw(''); setAck(false); setDelUser('') }}>
                      再想想
                    </Btn>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </Section>
    </div>
  )
}
