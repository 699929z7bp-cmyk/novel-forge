import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { Badge, Btn, Field, Input, PageHeader, Section } from '../components/ui'
import { loadPlan, planOf, seatRoom, type PlanId } from '../lib/license'
import { fetchLicenseStatus, redeemLicense, type LicenseStatus } from '../lib/licenseCloud'
import { restorePlanFromCloud } from '../lib/licenseRestore'
import { readSettings } from '../lib/sync'
import { toast } from '../lib/toast'

export function LicensePage() {
  const [plan, setPlan] = useState<PlanId>(loadPlan)
  const [key, setKey] = useState('')
  const [checking, setChecking] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [status, setStatus] = useState<LicenseStatus | null>(null)
  const members = useLiveQuery(() => db.members.count(), []) ?? 0
  const cur = planOf(plan)
  const room = seatRoom(plan, members)
  const signedIn = !!readSettings()

  // 进页时拉一次服务端授权状态：换设备登录后把档位显示恢复成账号里的那一份。
  // 恢复逻辑与启动 / 登录成功共用 licenseRestore，避免三处各写一遍各漂一点。
  useEffect(() => {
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
        : r.message ?? '授权码无效',
    })
    if (r.ok) {
      setPlan(r.plan!)
      void fetchLicenseStatus().then(setStatus)
      toast('授权码校验通过', 'ok')
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        step="◍"
        title="权益与席位"
        desc="内测阶段全部功能免费开放；授权码用于换设备时恢复你的档位。"
        actions={<Badge tone={room < 0 ? 'danger' : 'brand'}>{cur.name} · {members}/{cur.seats} 席</Badge>}
      />

      <Section title="当前权益" desc="档位由服务端授权码赋予，不影响写作、导出与同步；内测阶段全部功能开放。">
        <div className="rounded-xl border border-brand/40 bg-surface p-3.5">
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
      </Section>

      <Section title="席位" desc="席位按「协作者人数」算，不按设备算：一台电脑换着登录不算多占。">
        <div className="flex flex-wrap items-center gap-2 text-small text-ink-soft">
          <span>本机已登记协作者 <b className="text-ink">{members}</b> 人，方案上限 <b className="text-ink">{cur.seats}</b> 人。</span>
          {room < 0 ? (
            <Badge tone="danger">超 { -room } 席</Badge>
          ) : (
            <Badge tone="muted">余 {room} 席</Badge>
          )}
        </div>
        <p className="mt-2 text-small leading-relaxed text-ink-soft/85">
          超出席位不会锁你现有的书，只是不能再添加新的协作者。
        </p>
      </Section>

      <Section title="授权码" desc="填写授权码后，由服务端核验真伪并绑定到当前账号。">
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
        <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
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
      </Section>

      <Section title="使用说明">
        <ul className="space-y-1.5 text-small leading-relaxed text-ink-soft">
          <li>· 内测阶段全部功能免费开放，不设付费与续费，也不因档位限制写作、导出与同步。</li>
          <li>· 档位由服务端授权码确定；登录同一账号后会自动恢复成账号里记录的档位。</li>
          <li>· 席位上限只限制「添加协作者」，不会锁住已有内容；换到低档方案也不会删除数据。</li>
        </ul>
      </Section>
    </div>
  )
}
