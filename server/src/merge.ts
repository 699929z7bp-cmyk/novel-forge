import { randomUUID } from 'node:crypto'

/**
 * 分区级合并（纯函数，不碰 DB）。
 *
 * 为什么需要：一条行的 payload 是个大 JSON（细纲、人物、设定各占一块）。
 * 如果整行按 updatedAt 比新旧，两台设备「A 改第 2 块、B 改第 5 块」时，
 * 后同步的那台会把另一台的整块顶掉。这里给每个顶层键单独比时间。
 *
 * 规则（与《墨稿》payloadMerge 一致，那套已有 669 项测试背书）：
 *  ① 两边都有 __at[k] → 时间新的赢，相等保本地
 *  ② 只有一边打点 → 打点的那边赢（说明它真被改过，另一边是照抄的旧值）
 *  ③ 两边都没打点 → 退回整行时间兜底（老数据不回归）
 *  ④ 坏数据 → 保留本地，宁可这次不合，也不清空
 */

export interface MergeResult {
  /** 合并后的 payload */
  payload: Record<string, unknown>
  /** 本次「远端把本地顶掉」的顶层键，用于回执告诉客户端合了哪几块 */
  sections: string[]
  error?: string
}

type Obj = Record<string, unknown>

/** 行的簿记字段：合并时保留，但不算作者改过的「一块」 */
const BOOKKEEPING = new Set(['id', 'gid', 'projectId', 'updatedAt', 'createdAt'])

const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)

function asObj(v: unknown): Obj | null {
  if (typeof v === 'string') {
    try {
      const p = JSON.parse(v) as unknown
      return isObj(p) ? p : null
    } catch {
      return null
    }
  }
  return isObj(v) ? v : null
}

/** 从 payload 的 __at 取每个分区的写入时间；形状不对就当没有 */
export function sectionTimes(o: Obj): Record<string, number> {
  const raw = o.__at
  if (!isObj(raw)) return {}
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(raw)) {
    const n = Number(v)
    if (Number.isFinite(n) && n > 0) out[k] = n
  }
  return out
}

const sameJson = (a: unknown, b: unknown): boolean => {
  try {
    return JSON.stringify(a) === JSON.stringify(b)
  } catch {
    return false
  }
}

export function mergePayload(
  localRaw: unknown,
  remoteRaw: unknown,
  localAt: number,
  remoteAt: number,
): MergeResult {
  const L = asObj(localRaw)
  if (!L) return { payload: {}, sections: [], error: 'local-bad-json' }
  const R = asObj(remoteRaw)
  if (!R) return { payload: L, sections: [], error: 'remote-bad-json' }

  const lat = sectionTimes(L)
  const rat = sectionTimes(R)
  const keys = new Set<string>([...Object.keys(L), ...Object.keys(R)])
  keys.delete('__at')
  // __updatedAt 是整行时间戳，不是分区，别当成一块去合
  keys.delete('__updatedAt')

  const out: Obj = {}
  const at: Record<string, number> = {}
  const sections: string[] = []

  for (const k of keys) {
    const hasL = Object.prototype.hasOwnProperty.call(L, k)
    const hasR = Object.prototype.hasOwnProperty.call(R, k)
    const la = lat[k] || 0
    const ra = rat[k] || 0
    let remoteWins: boolean
    if (hasL && !hasR) remoteWins = false
    else if (!hasL && hasR) remoteWins = true
    else if (la && ra) remoteWins = ra > la
    else if (la) remoteWins = false
    else if (ra) remoteWins = true
    else remoteWins = remoteAt > localAt

    out[k] = (remoteWins ? R : L)[k]
    /* 只给「真有写入时间」或「单边新增」的键落点；两边都没点时保持无点，
       否则会凭空盖一个「最新」时间，把别的设备后到的修改压掉 */
    if (la || ra) at[k] = Math.max(la, ra)
    else if (hasL !== hasR) at[k] = remoteWins ? remoteAt : localAt
    // 行的簿记字段照常跟着赢家走，但它们不是「分区」，不该报成冲突
    if (remoteWins && hasL && !sameJson(L[k], R[k]) && !BOOKKEEPING.has(k)) sections.push(k)
  }

  return { payload: { ...out, __at: at }, sections }
}

/** 墓碑：本地记录某个 key 在某时刻被删；云端旧文档里还有它时不复活 */
export interface Tomb {
  tbl: string
  gid: string
  at: number
}

export function mergeTombs(a: Tomb[] | null | undefined, b: Tomb[] | null | undefined): Tomb[] {
  const m = new Map<string, Tomb>()
  for (const t of [...(a ?? []), ...(b ?? [])]) {
    if (!t || !t.tbl || !t.gid) continue
    const k = `${t.tbl}\u0000${t.gid}`
    const cur = m.get(k)
    if (!cur || t.at > cur.at) m.set(k, t)
  }
  return [...m.values()]
}

/** 删除判定：墓碑时间不早于该行时间 → 这行已被删，不许复活 */
export function tombBlocks(tombs: Tomb[] | null | undefined, tbl: string, gid: string, rowAt: number): boolean {
  const t = (tombs ?? []).find((x) => x.tbl === tbl && x.gid === gid)
  return !!t && t.at >= rowAt
}

/** 服务端给新行生成 gid 用（客户端没带时兜底） */
export const newGid = (): string => randomUUID()


