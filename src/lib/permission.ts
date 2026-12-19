import type { MemberRole } from '../db/types'

/**
 * 角色 → 能力矩阵。
 *
 * 只列「会影响别人」的能力，不把「能不能改字号」这种个人偏好算进来。
 * 矩阵是唯一真源：UI 里的禁用状态、写库前的拦截都从这里读，
 * 免得出现「按钮亮着但点下去没反应」。
 *
 * 权限有两层：本机自切身份（视角）+ 服务端角色上限（真实权限）。
 * 最终生效 = 两者的较小值：本机只能降权看稿，不能给自己提权改别人的书。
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

/** 权限等级：数字越大权限越高。用于「本机自切只能降权、不能提权」 */
const ROLE_LEVEL: Record<MemberRole, number> = { 只读: 0, 运营: 1, 编辑: 2, 作者: 3 }

/**
 * 服务端角色表（gid → owner/editor/reader）。
 * 数据来自 nf_projects()，每次拉项目列表都会刷新。
 */
let serverRoles: Record<string, string> = {}
/** 当前正在编辑的云端项目 gid */
let activeGid: string | null = null

/**
 * 服务端角色 → 本机权限上限。
 * reader 是唯一会真正收紧的角色：云端说你只读，本机切什么都是只读。
 * owner/editor 在本机可以自由切换视角（服务端 push 仍按真实角色校验）。
 */
export function serverRoleToCeiling(remote: string | undefined): MemberRole | null {
  return remote === 'reader' ? '只读' : null
}

function currentCeiling(): MemberRole | null {
  const remote = activeGid ? serverRoles[activeGid] : undefined
  return serverRoleToCeiling(remote)
}

function notify(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('nf:role'))
}

/** 云端项目列表回来后调用：把每个 gid 的真实角色记下来 */
export function applyServerRoles(projects: Array<{ gid: string; role?: string }>): void {
  const next: Record<string, string> = {}
  for (const p of projects) if (p.gid && p.role) next[p.gid] = p.role
  serverRoles = next
  notify()
}

/** 切换当前项目时调用：gid 决定用哪条服务端角色做上限 */
export function setActiveGid(gid: string | null): void {
  if (gid === activeGid) return
  activeGid = gid
  notify()
}

/** 给 UI 显示：当前上限来自哪本书、什么角色 */
export function roleCeiling(): { gid: string | null; remote: string | null; ceiling: MemberRole | null } {
  const remote = activeGid ? serverRoles[activeGid] ?? null : null
  return { gid: activeGid, remote, ceiling: serverRoleToCeiling(remote ?? undefined) }
}

function loadRawRole(): MemberRole {
  try {
    const v = localStorage.getItem(KEY)
    if (v === '作者' || v === '编辑' || v === '运营' || v === '只读') return v
  } catch {
    /* 隐私模式下读不到，按作者处理 */
  }
  return '作者'
}

/**
 * 当前生效身份 = 本机自切值 ∩ 服务端上限。
 * 云端说你是 reader，本机无论怎么切都只能是只读；没有云端信息时按本机自切走。
 */
export function loadRole(): MemberRole {
  const raw = loadRawRole()
  const ceiling = currentCeiling()
  if (!ceiling) return raw
  return ROLE_LEVEL[raw] <= ROLE_LEVEL[ceiling] ? raw : ceiling
}

/** 本机自切：只存「想用哪个视角看稿」，真正的权限由服务端角色决定 */
export function saveRole(role: MemberRole): void {
  try {
    localStorage.setItem(KEY, role)
  } catch {
    /* 存不下也不该挡住人 */
  }
  notify()
}
