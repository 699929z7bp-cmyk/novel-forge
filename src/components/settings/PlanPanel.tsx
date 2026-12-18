import { useNavigate } from 'react-router-dom'
import { Badge, Btn, Section } from '../ui'
import { PLANS, loadPlan } from '../../lib/license'

/** 套餐与账单：展示当前方案与能去哪里，不摆点了没反应的入口。 */
export function PlanPanel() {
  const navigate = useNavigate()
  const plan = PLANS.find((p) => p.id === loadPlan()) ?? PLANS[PLANS.length - 1]

  return (
    <div className="space-y-4">
      <Section title="当前套餐" desc="套餐记录在这台电脑上，换设备后需要重新选择。">
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="text-body font-semibold">{plan.name}</span>
          <Badge tone="brand">试用中</Badge>
          <span className="text-xs text-ink-soft">{plan.price}</span>
        </div>
        <div className="mt-2 text-xs leading-relaxed text-ink-soft">
          席位上限 {plan.seats} 人{plan.books ? ` · 最多 ${plan.books} 本书` : ' · 不限书数'}。试用期内全部功能开放，不限制导出与同步。
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Btn variant="primary" onClick={() => navigate('/license')}>查看套餐与席位</Btn>
          <Btn variant="ghost" onClick={() => navigate('/contracts')}>合同与稿费台账</Btn>
        </div>
      </Section>

      <Section title="账单与发票" desc="订单、发票与续费入口会在开放购买后显示，现在这一页只展示当前方案。">
        <div className="text-xs leading-relaxed text-ink-soft">
          现在无需付款即可使用全部写作功能。需要开票或续费时，我们会在这里提供入口。
        </div>
      </Section>
    </div>
  )
}
