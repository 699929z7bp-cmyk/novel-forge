import { useNavigate } from 'react-router-dom'
import { Badge, Btn, Section } from '../ui'
import { PLANS, loadPlan } from '../../lib/license'

/**
 * 套餐与账单：只展示「本机台账 + 能跳到哪」，不摆假按钮。
 * 支付没接，就不做「立即购买 / 开发票」这种点了没反应的入口。
 */
export function PlanPanel() {
  const navigate = useNavigate()
  const plan = PLANS.find((p) => p.id === loadPlan()) ?? PLANS[PLANS.length - 1]

  return (
    <div className="space-y-4">
      <Section title="当前套餐" desc="套餐记在这台电脑上，换设备不会带走；正式收费后以服务端开通状态为准。">
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="text-body font-semibold">{plan.name}</span>
          <Badge tone="brand">试用中</Badge>
          <span className="text-xs text-ink-soft">{plan.price}</span>
        </div>
        <div className="mt-2 text-xs leading-relaxed text-ink-soft">
          席位上限 {plan.seats} 人{plan.books ? ` · 最多 ${plan.books} 本书` : ' · 不限书数'}。试用期内全部功能打开，不锁导出、不锁同步。
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Btn variant="primary" onClick={() => navigate('/license')}>查看套餐与席位</Btn>
          <Btn variant="ghost" onClick={() => navigate('/contracts')}>合同与稿费台账</Btn>
        </div>
      </Section>

      <Section title="账单与发票" desc="还没接支付，所以这里不摆订单、发票、续费按钮——摆一个点了没反应的入口比不摆更糟。">
        <div className="text-xs leading-relaxed text-ink-soft">
          接入支付后，这一块会显示订单记录、发票抬头、续费日与降级入口。
        </div>
      </Section>
    </div>
  )
}
