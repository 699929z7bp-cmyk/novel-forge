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

export function savePlan(id: PlanId): void {
  try {
    localStorage.setItem(KEY, id)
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

/**
 * 旧版本地校验和（MOGAO-XXXX-XXXX-XXXX）——已废弃，页面不再使用。
 * 真正的验签走 lib/licenseCloud.ts 的 redeemLicense()（服务端查库）。
 * 这里保留仅供历史单测引用，不可再当作授权依据：造一个过校验的码毫无意义。
 */
export function verifyKey(key: string): boolean {
  const m = key.trim().toUpperCase().match(/^MOGAO-([A-Z0-9]{4})-([A-Z0-9]{4})-([A-Z0-9]{4})$/)
  if (!m) return false
  const body = m[1] + m[2]
  let sum = 0
  for (let i = 0; i < body.length; i++) sum = (sum * 31 + body.charCodeAt(i)) % 1296
  const expect = sum.toString(36).toUpperCase().padStart(4, '0').slice(-4)
  return expect === m[3]
}

/** 旧版演示用（造一个能过本地校验和的码）——已废弃，仅供历史单测引用 */
export function makeKey(body: string): string {
  const b = body.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8).padEnd(8, 'X')
  let sum = 0
  for (let i = 0; i < b.length; i++) sum = (sum * 31 + b.charCodeAt(i)) % 1296
  const tail = sum.toString(36).toUpperCase().padStart(4, '0').slice(-4)
  return `MOGAO-${b.slice(0, 4)}-${b.slice(4, 8)}-${tail}`
}