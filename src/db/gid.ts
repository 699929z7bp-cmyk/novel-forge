/** 全局唯一身份（gid）。本地自增 id 只在本机有意义，跨设备必撞；
 *  同步、协作一律认 gid，id 只当本地行号用。 */
export const GID_TABLES = [
  'projects',
  'worldDims',
  'goldenFingers',
  'characters',
  'factions',
  'powerSystems',
  'terms',
  'volumes',
  'chapters',
  'foreshadows',
  'constraints',
  'numericFacts',
  'dismissed',
  'benchmarks',
  'signals',
  'readers',
  'retention',
  'opsDaily',
  'direction',
  'trash',
  'settingTrash',
  'relations',
  'timeline',
  'snapshots',
  'materials',
  'publishPlans',
  'annotations',
] as const

export type GidTable = (typeof GID_TABLES)[number]

export const newGid = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : /* 老 WebView 兜底：v4 手搓 */
      'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
      })

export interface GidResult<T> {
  rows: T[]
  /** 新打的 gid 数量 */
  assigned: number
  /** 已有 gid 但和别的行撞了、被重打的条数（正常应为 0） */
  deduped: number
}

/**
 * 给一批行补 gid，纯函数、可重入：
 * ① 已有 gid 的保留（重跑不会换身份，否则同步会对不上）
 * ② 缺 gid 的补一个
 * ③ 撞车的重打一个（否则唯一索引会整批写入失败）
 */
export function withGids<T extends { gid?: string }>(rows: T[], gen: () => string = newGid): GidResult<T> {
  const seen = new Set<string>()
  let assigned = 0
  let deduped = 0
  const out = rows.map((row) => {
    const cur = typeof row.gid === 'string' ? row.gid.trim() : ''
    if (cur && !seen.has(cur)) {
      seen.add(cur)
      return row
    }
    if (cur) deduped += 1
    else assigned += 1
    let gid = gen()
    while (seen.has(gid)) gid = gen()
    seen.add(gid)
    return { ...row, gid }
  })
  return { rows: out, assigned, deduped }
}
