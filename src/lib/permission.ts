import type { MemberRole } from '../db/types'

/**
 * 角色 → 能力矩阵。
 *
 * 只列「会影响别人」的能力，不把「能不能改字号」这种个人偏好算进来。
 * 矩阵是唯一真源：UI 里的禁用状态、写库前的拦截都从这里读，
 * 免得出现「按钮亮着但点下去没反应」。
 */
export type Capability = 'edit' | 'plan' | 'ops' | 'export' | 'invite' | 'deleteBook'

export const ROLE_MATRIX: Record<MemberRole, Capability[]> = {
  作者: ['edit', 'plan', 'ops', 'export', 'invite', 'deleteBook'],
  编辑: ['plan', 'export', 'invite'],
  运营: ['ops', 'export'],
  只读: ['export'],
}

export function can(role: MemberRole, cap: Capability): boolean {
  return ROLE_MATRIX[role].includes(cap)
}

/** 只读不是「少几个按钮」，是「一行字都不许改」 */
export function isReadOnly(role: MemberRole): boolean {
  return role === '只读'
}

export const ROLE_HINT: Record<MemberRole, string> = {
  作者: '能改正文、能改选题、能删书。默认身份。',
  编辑: '能看全稿、导出、批注，不能改正文。给责编用。',
  运营: '只看运营数据与封面文案，不能碰正文和设定。',
  只读: '只能看和导出。给外部审稿、影视方、法务用。',
}

export const CAP_CN: Record<Capability, string> = {
  edit: '改正文 / 选题',
  plan: '看全稿、写批注',
  ops: '看运营数据',
  export: '导出',
  invite: '邀请协作者',
  deleteBook: '删书',
}

const KEY = 'nf:active-role'

/** 本机身份：存在 localStorage，刷新不丢；非法值回落作者 */
export function loadRole(): MemberRole {
  try {
    const v = localStorage.getItem(KEY)
    if (v === '作者' || v === '编辑' || v === '运营' || v === '只读') return v
  } catch {
    /* 隐私模式下读不到，按作者处理 */
  }
  return '作者'
}

export function saveRole(role: MemberRole): void {
  try {
    localStorage.setItem(KEY, role)
  } catch {
    /* 存不下也不该挡住人 */
  }
}