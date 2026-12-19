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

/** 服务端角色提升的专用事件：只有 reader → owner/editor 才派发，detail 是提升的 gid 列表。
 *  自动同步订阅它来清掉「这本书不归我」的短期记忆并立刻重试，不用重启 App。
 *  不复用 nf:role —— 那个每次拉列表、每次本机切视角都发，监听它重试会自我循环。 */
export const ROLE_PROMOTED_EVENT = 'nf:role-promoted'

/** 云端项目列表回来后调用：把每个 gid 的真实角色记下来 */
export function applyServerRoles(projects: Array<{ gid: string; role?: string }>): void {
  const next: Record<string, string> = {}
  for (const p of projects) if (p.gid && p.role) next[p.gid] = p.role
  /* 只有「原本是 reader、现在可写」才算真提升；新出现的 gid 不算（那是首次拉取，
     自动同步本来就会推它，不需要额外重试）。避免首次登录就触发一轮多余同步。 */
  const promoted: string[] = []
  for (const [gid, role] of Object.entries(next)) {
    if (serverRoles[gid] === 'reader' && (role === 'editor' || role === 'owner')) promoted.push(gid)
  }
  serverRoles = next
  notify()
  if (promoted.length && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(ROLE_PROMOTED_EVENT, { detail: promoted }))
  }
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

/** 服务端角色用作者看得懂的话说，不把 owner/editor/reader 甩给作者 */
export function serverRoleLabel(remote: string | null | undefined): string {
  if (remote === 'owner') return '作者（所有者）'
  if (remote === 'editor') return '编辑'
  if (remote === 'reader') return '只读'
  return '未确认'
}

/** 本机想用的视角（不受服务端上限影响），用来解释「视角」和「真实权限」的差别 */
export function viewRole(): MemberRole {
  return loadRawRole()
}

/**
 * 说清楚「本机视角」与「云端真实权限」的关系。
 * editor 本机切作者能改稿，但上传仍按云端角色判，必须提前讲明白，
 * 否则作者会改半天才发现推不上去。
 */
export function roleViewNote(): string {
  const remote = roleCeiling().remote
  if (!remote) return '这是本机视角；云端角色还没确认，暂时只按本机视角走。'
  const real = serverRoleLabel(remote)
  if (remote === 'reader') return `云端真实角色是${real}：本机切什么都是只读，改不了正文。`
  if (remote === 'editor' && viewRole() === '作者') {
    return `本机视角是作者，但云端真实角色是${real}：可以改本机稿，上传会按云端角色判，可能推不上去。`
  }
  return `本机视角与云端真实角色（${real}）一致；上传按云端角色执行。`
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
