import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge, Section } from '../ui'
import { PLANS, PLAN_CHANGED, loadPlan, type PlanId } from '../../lib/license'

/** 权益与席位：只讲当前档位，不摆商业化入口；与授权页共用同一数据源 loadPlan。 */
export function PlanPanel() {
  const [planId, setPlanId] = useState<PlanId>(loadPlan)
  // 授权页校验通过后 savePlan 会发事件，这边跟着变，两处数字始终一致
  useEffect(() => {
    const onPlan = () => setPlanId(loadPlan())
    window.addEventListener(PLAN_CHANGED, onPlan)
    return () => window.removeEventListener(PLAN_CHANGED, onPlan)
  }, [])
  const plan = PLANS.find((p) => p.id === planId) ?? PLANS[PLANS.length - 1]

  return (
    <div className="space-y-4">
      <Section title="当前权益" desc="内测阶段全功能开放；登录同一账号后档位会自动恢复。">
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="text-body font-semibold">{plan.name}</span>
          <Badge tone="brand">试用中</Badge>
        </div>
        <div className="mt-2 text-small leading-relaxed text-ink-soft">
          席位上限 {plan.seats} 人{plan.books ? ` · 最多 ${plan.books} 本书` : ' · 不限书数'}。试用期内全部功能开放，不限制导出与同步。
        </div>
        <Link to="/license" className="mt-2 inline-flex h-7 items-center text-small text-brand hover:underline">
          授权码、激活历史与权益详情 →
        </Link>
      </Section>
    </div>
  )
}
