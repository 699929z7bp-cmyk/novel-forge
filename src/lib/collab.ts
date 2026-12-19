/**
 * 协作态数据位（纯类型 + 纯函数）
 *
 * 只管本机展示用的协作者摘要，不负责拉取成员或在线状态——
 * 真实成员、角色与权限以服务端 nf_members / nf_projects 为准（见 permission.ts）。
 * 这里的纯函数只把已拿到的列表汇总成计数与头像，不在 UI 里临时拼字段。
 */

export interface Collaborator {
  id: string
  name: string
  /** 是否在线；缺省按离线处理 */
  online?: boolean
  /** 是否在当前内容上存在未解决冲突 */
  conflict?: boolean
}

export interface CollabSummary {
  /** 协作者总数 */
  count: number
  /** 在线人数 */
  onlineCount: number
  /** 是否存在未解决冲突 */
  hasConflict: boolean
  /** 实际展示的头像（截断到上限内） */
  shown: Collaborator[]
}

/** 汇总协作者：计数、在线数、是否有冲突，并按上限截断展示头像 */
export function collabSummary(list: Collaborator[], maxAvatars = 3): CollabSummary {
  const shown = list.slice(0, Math.max(0, maxAvatars))
  return {
    count: list.length,
    onlineCount: list.filter((c) => c.online).length,
    hasConflict: list.some((c) => c.conflict),
    shown,
  }
}
