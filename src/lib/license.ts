/**
 * 权益档位与席位。
 *
 * 内测阶段：全部功能免费开放，档位只影响席位数字的展示，不影响任何写作功能；默认 studio 全解锁。
 * 没有价格、没有支付、没有功能门控——档位由服务端授权码赋予（见 lib/licenseCloud.ts），
 * 本机不展示价格、也不提供自选档位。loadPlan/savePlan 只管「本机展示哪一档」，不参与验真。
 */
export type PlanId = 'free' | 'pro' | 'studio'

export interface Plan {
  id: PlanId
  name: string
  /** 席位上限：1 表示只有自己 */
  seats: number
  /** 能挂几本书到宇宙 / 台账；0 = 不限 */
  books: number
  features: string[]
}

export const PLANS: Plan[] = [
  {
    id: 'free',
    name: '免费版',
    seats: 1,
    books: 1,
    features: ['本机写作', 'TXT / Markdown 导出', '选题体检与篇幅倒推', '自动保存与整库备份'],
  },
  {
    id: 'pro',
    name: '专业版',
    seats: 3,
    books: 0,
    features: ['云同步与多设备', 'Word / EPUB / HTML 导出', 'Obsidian 分章包、JSON 结构化', '宇宙 / 系列管理', '合同与稿费台账'],
  },
  {
    id: 'studio',
    name: '工作室版',
    seats: 10,
    books: 0,
    features: ['多席位与角色权限', '编辑 / 运营协作', '合规自查库', '批量导出与团队台账', '优先支持'],
  },
]

const KEY = 'nf:plan'

/** 默认给工作室试用：宁可多给，不要一上手就锁功能 */
export function loadPlan(): PlanId {
  try {
    const v = localStorage.getItem(KEY)
    if (v === 'free' || v === 'pro' || v === 'studio') return v
  } catch {
    /* 读不到按试用 */
  }
  return 'studio'
}

export const PLAN_CHANGED = 'nf:plan-changed'
export const PLAN_ACTIVITY_KEY = 'nf:plan-activity'

export function savePlan(id: PlanId): void {
  try {
    localStorage.setItem(KEY, id)
  } catch {
    /* ignore */
  }
  // 档位变更后通知同页其他组件（设置页权益卡 / 授权页）刷新，避免两处数字不一致；
  // Node 单测环境没有 window，缺省不广播即可
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PLAN_CHANGED, { detail: id }))
  }
}

/** 激活历史：只记成功校验的授权码后四位与时间，供授权页回看；不存完整码 */
export interface PlanActivity {
  at: number
  plan: PlanId
  tail: string
}
export function readPlanActivity(): PlanActivity[] {
  try {
    const raw = localStorage.getItem(PLAN_ACTIVITY_KEY)
    return raw ? (JSON.parse(raw) as PlanActivity[]) : []
  } catch {
    return []
  }
}
export function appendPlanActivity(entry: PlanActivity): void {
  try {
    const list = readPlanActivity()
    list.unshift(entry)
    localStorage.setItem(PLAN_ACTIVITY_KEY, JSON.stringify(list.slice(0, 20)))
  } catch {
    /* ignore */
  }
}

export function planOf(id: PlanId): Plan {
  return PLANS.find((p) => p.id === id) ?? PLANS[2]
}

/** 席位够不够：返回还能加几个，负数表示超了 */
export function seatRoom(plan: PlanId, members: number): number {
  return planOf(plan).seats - members
}

/* 旧版本地校验和与造码函数已删除（2026-12-19 阶段 E）：
 * 它们能造出过校验的假码，留着只会误导。真正的验签走 lib/licenseCloud.ts 的
 * redeemLicense()（服务端查库）；PLANS / loadPlan / savePlan 保留供席位展示。 */