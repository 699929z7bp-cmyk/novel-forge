import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../db/db'
import { Badge, Btn, Field, Input, Section } from '../ui'
import { appendPlanActivity, loadPlan, planOf, readPlanActivity, seatRoom, type PlanId } from '../../lib/license'
import { fetchLicenseStatus, redeemLicense, resetLicenseProbe, type LicenseStatus } from '../../lib/licenseCloud'
import { restorePlanFromCloud } from '../../lib/licenseRestore'
import { readSettings } from '../../lib/sync'
import { toast } from '../../lib/toast'

/** 把服务端一句笼统的「无效」翻成人话：过期 / 已用 / 设备上限各有各的下一步 */
function refineError(message?: string): string {
  const m = (message ?? '').trim()
  if (!m) return '授权码无效：请核对码是否抄错，或联系服务方'
  if (/过期|expired/i.test(m)) return `${m}。这个码已过有效期，找服务方换一个新码`
  if (/已用|已绑定|used|occupied/i.test(m)) return `${m}。一个码只能绑一个账号，换设备请登录同一账号，不要重复绑`
  if (/设备|device|席位|seat/i.test(m)) return `${m}。设备 / 席位已满，先解绑旧设备或升级席位`
  if (/撤销|revoked|无效|不存在|invalid/i.test(m)) return `${m}。请确认码没抄错，或联系服务方重新发放`
  return m
}

export function LicensePanel() {
  const [plan, setPlan] = useState<PlanId>(loadPlan)
  const [key, setKey] = useState('')
  const [checking, setChecking] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [status, setStatus] = useState<LicenseStatus | null>(null)
  const [activity, setActivity] = useState(() => readPlanActivity())
  const members = useLiveQuery(() => db.members.count(), []) ?? 0
  const cur = planOf(plan)
  const room = seatRoom(plan, members)
  const signedIn = !!readSettings()

  /**
   * 拉服务端授权状态：换设备登录后把档位显示恢复成账号里的那一份。
   *
   * 只在「确实可能有授权码」时才自动问：本机是 free 且从没兑换过，账号里也不会有码，
   * 每次进账号页白打一个 404（云端 nf_license_status 还没上线）。其余情况留给下面的
   * 「核对」按钮，用户想知道就问，问不到也不影响写作。
   */
  const pullStatus = () => {
    let alive = true
    void fetchLicenseStatus().then((s) => {
      if (!alive) return
      setStatus(s)
      void restorePlanFromCloud(s).then((ok) => {
        if (alive && ok) setPlan(loadPlan())
      })
    })
    return () => {
      alive = false
    }
  }

  useEffect(() => {
    // 只有本机真的兑换过授权码才自动问一次：默认档位是 studio（内测全开），
    // 拿档位当判据等于每次进页都问，云端还没上线就每次留一条 404。
    if (readPlanActivity().length === 0) return
    return pullStatus()
    // 只在进页时判一次：之后再兑换由 check() 自己刷状态
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const check = async () => {
    if (!key.trim()) return
    if (!signedIn) {
      setResult({ ok: false, message: '请先登录同步账号，再校验授权码' })
      return
    }
    setChecking(true)
    setResult(null)
    const r = await redeemLicense(key)
    setChecking(false)
    setResult({
      ok: r.ok,
      message: r.ok
        ? `校验通过，已绑定到你当前账号（${planOf(r.plan!).name}）`
        : refineError(r.message),
    })
    if (r.ok) {
      setPlan(r.plan!)
      // 只记后四位，完整码不落地
      const tail = key.trim().replace(/-/g, '').slice(-4)
      appendPlanActivity({ at: Date.now(), plan: r.plan!, tail })
      setActivity(readPlanActivity())
      void fetchLicenseStatus().then(setStatus)
      toast('授权码校验通过', 'ok')
    }
  }

  return (
    <div className="space-y-4">

      <Section
        title="当前权益"
        desc="档位由服务端授权码赋予，不影响写作、导出与同步；内测阶段全部功能开放。"
        actions={
          signedIn ? (
            <Btn
              variant="ghost"
              size="sm"
              onClick={() => {
                resetLicenseProbe()
                setStatus(null)
                pullStatus()
                toast('已向云端核对一次', 'info')
              }}
            >
              核对云端权益
            </Btn>
          ) : undefined
        }
      >
        <div className="rounded-xl border border-brand/45 bg-surface p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-ink">{cur.name}</span>
            <Badge tone="brand">当前</Badge>
          </div>
          <div className="mt-0.5 text-small text-ink-soft/85">{cur.seats} 席 · {cur.books ? `最多 ${cur.books} 本书` : '书数不限'}</div>
          <ul className="mt-3 flex-1 space-y-1">
            {cur.features.map((f) => (
              <li key={f} className="flex gap-1.5 text-small leading-relaxed text-ink-soft">
                <span className="text-brand">·</span>
                <span>{f}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="mt-2 text-small leading-relaxed text-ink-soft/85">
          这些是内测阶段已经开放的能力，不设付费门槛，也不因档位多少而锁功能。
        </p>

        {/* 席位原来是单独一张卡（2026-12-30 D-8）：它只是档位的一个数字，并进来 */}
        <div className="mt-3 border-t border-line/70 pt-3">
          <div className="flex flex-wrap items-center gap-2 text-small text-ink-soft">
            <span>
              席位：本机已登记协作者 <b className="text-ink">{members}</b> 人，方案上限{' '}
              <b className="text-ink">{cur.seats}</b> 人（按人数算，不按设备算）。
            </span>
            {room < 0 ? <Badge tone="danger">超 { -room } 席</Badge> : <Badge tone="muted">余 {room} 席</Badge>}
          </div>
        </div>
      </Section>

      <Section title="授权码" desc="填写授权码后，由服务端核验真伪并绑定到当前账号；一台换着登录不算多占席位。">
        {!signedIn && (
          <p className="mb-2 text-small leading-relaxed text-ink-soft/85">
            当前未登录同步账号。授权码需要绑定到账号才能换设备使用，请先登录。
          </p>
        )}
        {status?.valid && (
          <p className="mb-2 text-small text-brand" role="status">
            当前账号已有有效授权：{status.plan ? planOf(status.plan).name : '—'}
            {status.expiresAt ? `（有效期至 ${status.expiresAt.slice(0, 10)}）` : '（长期有效）'}
          </p>
        )}
        {status?.reason === 'unavailable' && (
          <p className="mb-2 text-small leading-relaxed text-ink-soft/85" role="status">
            云端还没开通授权校验，先按本机记录的档位显示；不影响写作、导出与同步。
          </p>
        )}
        <div className="grid gap-3 grid-cols-[1fr_auto] items-end">
          <Field label="授权码" hint="格式 MOGAO-XXXX-XXXX-XXXX，漏写连字符也能识别">
            <Input
              value={key}
              onChange={(e) => {
                setKey(e.target.value)
                setResult(null)
              }}
              placeholder="MOGAO-ABCD-EFGH-JKLM"
              className="font-mono"
              disabled={checking}
            />
          </Field>
          <Btn variant="primary" className="h-9" onClick={() => void check()} disabled={!key.trim() || checking}>
            {checking ? '校验中…' : '校验并绑定'}
          </Btn>
        </div>
        {result && (
          <p className={`mt-2 text-small ${result.ok ? 'text-brand' : 'text-danger-ink'}`} role="status">
            {result.message}
          </p>
        )}
        <p className="mt-2 text-small leading-relaxed text-ink-soft/85">
          一个授权码只能绑定一个账号；换设备登录同一账号仍然有效。码不存在、已撤销、已过期或被别的账号占用，都会被拒绝。
        </p>
        <div className="mt-3 border-t border-line/70 pt-3">
          <div className="text-small font-medium text-ink">激活历史</div>
          <div className="mt-0.5 text-small leading-relaxed text-ink-soft/85">
            只留后四位与时间，完整码不落地。换设备出问题时可对一对什么时候绑过。
          </div>
        {activity.length === 0 ? (
          <p className="mt-2 text-small leading-relaxed text-ink-soft/85">还没有在本机激活过。校验通过一条授权码后，这里会记一笔。</p>
        ) : (
          <ul className="space-y-1">
            {activity.map((a, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 rounded-lg border border-line/70 bg-paper/50 px-2.5 py-1.5 text-small">
                <span className="tabular-nums text-ink-soft">{new Date(a.at).toLocaleString('zh-CN', { hour12: false })}</span>
                <Badge tone="brand">{planOf(a.plan).name}</Badge>
                <span className="font-mono text-ink-soft/85">••••{a.tail}</span>
              </li>
            ))}
          </ul>
        )}
        </div>

        <div className="mt-3 border-t border-line/70 pt-3">
          <div className="text-small font-medium text-ink">使用说明</div>
          <ul className="mt-1 space-y-1.5 text-small leading-relaxed text-ink-soft">
            <li>· 内测阶段全部功能免费开放，不设付费与续费，也不因档位限制写作、导出与同步。</li>
            <li>· 档位由服务端授权码确定；登录同一账号后会自动恢复成账号里记录的档位。</li>
            <li>· 席位上限只限制「添加协作者」，不会锁住已有内容；换到低档方案也不会删除数据。</li>
          </ul>
        </div>
      </Section>
    </div>
  )
}
