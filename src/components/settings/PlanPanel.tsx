import { useNavigate } from 'react-router-dom'
import { Badge, Btn, Section } from '../ui'
import { PLANS, loadPlan } from '../../lib/license'

/** 权益与席位：展示当前档位与能去哪里，不摆点了没反应的入口。 */
export function PlanPanel() {
  const navigate = useNavigate()
  const plan = PLANS.find((p) => p.id === loadPlan()) ?? PLANS[PLANS.length - 1]

  return (
    <div className="space-y-4">
      <Section title="当前权益" desc="内测阶段全功能开放；登录同一账号后档位会自动恢复。">
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="text-body font-semibold">{plan.name}</span>
          <Badge tone="brand">试用中</Badge>
        </div>
        <div className="mt-2 text-xs leading-relaxed text-ink-soft">
          席位上限 {plan.seats} 人{plan.books ? ` · 最多 ${plan.books} 本书` : ' · 不限书数'}。试用期内全部功能开放，不限制导出与同步。
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Btn variant="primary" onClick={() => navigate('/license')}>查看权益与席位</Btn>
          <Btn variant="ghost" onClick={() => navigate('/contracts')}>合同与稿费台账</Btn>
        </div>
      </Section>
    </div>
  )
}
