import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { Badge, Btn, Field, Input, PageHeader, Section } from '../components/ui'
import { PLANS, loadPlan, planOf, savePlan, seatRoom, verifyKey, type PlanId } from '../lib/license'
import { toast } from '../lib/toast'

export function LicensePage() {
  const [plan, setPlan] = useState<PlanId>(loadPlan)
  const [key, setKey] = useState('')
  const [checked, setChecked] = useState<null | boolean>(null)
  const members = useLiveQuery(() => db.members.count(), []) ?? 0
  const cur = planOf(plan)
  const room = seatRoom(plan, members)

  const pick = (id: PlanId) => {
    setPlan(id)
    savePlan(id)
    toast(`已切到${planOf(id).name}（本机）`, 'ok')
  }

  return (
    <div className="space-y-4">
      <PageHeader
        step="◍"
        title="套餐与席位"
        desc="这一页只回答两件事：你现在能用什么、还能坐几个人。收费链路尚未接入，默认是工作室试用，不假装已经付过钱。"
        actions={<Badge tone={room < 0 ? 'danger' : 'brand'}>{cur.name} · {members}/{cur.seats} 席</Badge>}
      />

      <div className="grid gap-3 lg:grid-cols-3">
        {PLANS.map((p) => (
          <div
            key={p.id}
            className={`flex flex-col rounded-xl border bg-surface p-3.5 ${
              p.id === plan ? 'border-brand/60 shadow-sm' : 'border-line'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-ink">{p.name}</span>
              {p.id === plan && <Badge tone="brand">当前</Badge>}
            </div>
            <div className="mt-1 text-lg font-semibold tracking-tight text-ink">{p.price}</div>
            <div className="mt-0.5 text-xs text-ink-soft/85">{p.seats} 席 · {p.books ? `最多 ${p.books} 本书` : '书数不限'}</div>
            <ul className="mt-3 flex-1 space-y-1">
              {p.features.map((f) => (
                <li key={f} className="flex gap-1.5 text-xs leading-relaxed text-ink-soft">
                  <span className="text-brand">·</span>
                  <span>{f}</span>
                </li>
              ))}
            </ul>
            <Btn
              variant={p.id === plan ? 'ghost' : 'primary'}
              className="mt-3 h-8"
              onClick={() => pick(p.id)}
              disabled={p.id === plan}
            >
              {p.id === plan ? '正在使用' : '切到这一档'}
            </Btn>
          </div>
        ))}
      </div>

      <Section title="席位" desc="席位按「协作者人数」算，不按设备算：一台电脑换着登录不该多收钱。">
        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-soft">
          <span>本机已登记协作者 <b className="text-ink">{members}</b> 人，套餐上限 <b className="text-ink">{cur.seats}</b> 人。</span>
          {room < 0 ? (
            <Badge tone="danger">超 { -room } 席</Badge>
          ) : (
            <Badge tone="muted">余 {room} 席</Badge>
          )}
        </div>
        <p className="mt-2 text-xs leading-relaxed text-ink-soft/85">
          超席位时不会锁你现有的书，只禁止继续加人 —— 断人财路的做法不适合写作工具。
        </p>
      </Section>

      <Section title="许可证" desc="粘贴服务端签发的 key。本地只做格式与校验位检查，防不了破解，正式版必须服务端验签。">
        <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <Field label="许可证 key" hint="格式 MOGAO-XXXX-XXXX-XXXX">
            <Input
              value={key}
              onChange={(e) => {
                setKey(e.target.value)
                setChecked(null)
              }}
              placeholder="MOGAO-ABCD-EFGH-1234"
              className="font-mono"
            />
          </Field>
          <Btn
            variant="primary"
            className="h-9"
            onClick={() => {
              const ok = verifyKey(key)
              setChecked(ok)
              toast(ok ? '校验位通过，已记为本机许可' : '校验位不对，检查是否漏字符', ok ? 'ok' : 'error')
            }}
            disabled={!key.trim()}
          >
            校验
          </Btn>
        </div>
        {checked !== null && (
          <p className={`mt-2 text-xs ${checked ? 'text-brand' : 'text-danger-ink'}`} role="status">
            {checked ? '通过。离线可用；联网后仍会向服务端复核。' : '未通过。key 区分大小写以外的空格，前后空格会被忽略。'}
          </p>
        )}
      </Section>

      <Section title="边界说明" desc="写给接手的人，也写给未来的自己。">
        <ul className="space-y-1.5 text-xs leading-relaxed text-ink-soft">
          <li>· 没有支付、没有订单、没有退款流程。这一页不做收银台，只做状态展示。</li>
          <li>· 套餐切换只写本机 localStorage，换电脑不会跟着走；接后端时改成读账号权益。</li>
          <li>· 席位上限只拦「加人」，不锁已有内容；降档不会删数据。</li>
        </ul>
      </Section>
    </div>
  )
}