/**
 * 字段级合并：两台设备各改不同字段时，按「每个字段最后一次改动时间」比新旧。
 *
 * 服务端 nf_merge 已经支持 `__at`；客户端拉取时也要按同一套规则落地，
 * 否则「本地整行比云端新」会直接跳过整行，把云端改过的另一个字段挡在门外。
 *
 * 没有 `fieldAt` 的老数据仍按整行 updatedAt 兜底，不改变既有表的行为。
 */

export type FieldMap = Record<string, unknown>
export type StampMap = Record<string, number>

const META = new Set(['id', 'gid', 'projectId', '__at', '__updatedAt', 'fieldAt', 'updatedAt'])

export function stampMap(value: unknown): StampMap {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const out: StampMap = {}
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const n = Number(v)
    if (Number.isFinite(n) && n > 0) out[k] = n
  }
  return out
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

export interface FieldMergeResult {
  /** 合并后的行，不含 id / gid / projectId 等身份字段 */
  payload: FieldMap
  /** 合并后的字段时间戳，可直接存成 fieldAt */
  fieldAt: StampMap
  /** 远端赢、且两边值确实不同的字段：这些是拉取时要落地的改动 */
  remoteWins: string[]
  /** 本地赢、且两边值确实不同的字段：这些改动还要留在 outbox 里等推送 */
  localWins: string[]
}

/**
 * 按字段比新旧。`localAt` / `remoteAt` 是整行更新时间，只给没有字段时间戳的老数据兜底。
 */
export function mergeFields(
  local: FieldMap,
  remote: FieldMap,
  localAt = 0,
  remoteAt = 0,
): FieldMergeResult {
  const localStamps = stampMap(local.fieldAt ?? local.__at)
  const remoteStamps = stampMap(remote.__at)
  const payload: FieldMap = {}
  const fieldAt: StampMap = { ...localStamps }
  const remoteWins: string[] = []
  const localWins: string[] = []

  const keys = new Set([...Object.keys(local), ...Object.keys(remote)])
  for (const key of keys) {
    if (META.has(key)) continue
    const hasLocal = Object.prototype.hasOwnProperty.call(local, key)
    const hasRemote = Object.prototype.hasOwnProperty.call(remote, key)

    if (!hasRemote) {
      payload[key] = local[key]
      continue
    }

    if (!hasLocal) {
      payload[key] = remote[key]
      const at = remoteStamps[key] ?? remoteAt
      if (at > 0) fieldAt[key] = Math.max(fieldAt[key] ?? 0, at)
      remoteWins.push(key)
      continue
    }

    const lv = local[key]
    const rv = remote[key]
    const la = localStamps[key] ?? localAt
    const ra = remoteStamps[key] ?? remoteAt
    // 同刻时整行更新的那边算新；再同刻则保留本地，避免无意义抖动
    const takeRemote = ra > la || (ra > 0 && ra === la && remoteAt > localAt)
    payload[key] = takeRemote ? rv : lv
    const newest = Math.max(la, ra)
    if (newest > 0) fieldAt[key] = Math.max(fieldAt[key] ?? 0, newest)
    if (!same(lv, rv)) {
      if (takeRemote) remoteWins.push(key)
      else localWins.push(key)
    }
  }

  const lu = Number(local.updatedAt ?? 0)
  const ru = Number(remote.updatedAt ?? 0)
  const newestRow = Math.max(lu, ru)
  if (newestRow > 0) payload.updatedAt = newestRow

  return { payload, fieldAt, remoteWins, localWins }
}

/** 给新写入的字段打时间戳；没改的字段保留旧时间 */
export function stampFields(prev: StampMap | undefined, keys: string[], at: number): StampMap {
  const out: StampMap = { ...(prev ?? {}) }
  for (const key of keys) out[key] = at
  return out
}
