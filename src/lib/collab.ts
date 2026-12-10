/**
 * 协作态数据位（纯类型 + 纯函数）
 *
 * 当前产品定位单人写作：协作者列表尚未接后端。这里先把类型口径与汇总
 * 纯函数定下来，后续接入「邀请成员 / 在线状态 / 编辑冲突」时直接复用，
 * 不在 UI 里临时拼字段。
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
