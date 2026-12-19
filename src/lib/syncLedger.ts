/**
 * 同步账本（阶段 C / 增强 4.1）。
 *
 * 冲突明细以前只在「这次同步的结果」里看一眼，刷新就没了，还得逐条点保留/采用。
 * 这里把每次「有动作」的 push/pull 落成本机账目，按时间回看，并支持一次批量处置。
 *
 * 本机派生表：不进备份、不进同步、不进 gid 体系；换账号清库时跟着清。
 * 写入失败一律静默——账本只是回看，绝不能因为它让同步失败。
 */
import { db, now } from '../db/db'
import type { ID, LedgerMerge, SyncLedgerRow } from '../db/types'
export type { SyncLedgerRow } from '../db/types'

/** 最多留多少条：自用场景足够回看，又不让它无限涨 */
const KEEP = 300

/** 这一笔有没有「实际动作」：空转的自动同步不入账，免得刷爆账本 */
export function hasAction(r: Omit<SyncLedgerRow, 'id' | 'at' | 'resolved'>): boolean {
  return r.pushed > 0 || r.pulled > 0 || r.removed > 0 || r.blocked > 0 || r.archived > 0 || r.truncated || r.merges.length > 0
}

/** 记一笔 push/pull；无动作则跳过，写失败静默 */
export async function appendLedger(
  projectId: ID,
  kind: 'push' | 'pull',
  data: {
    pushed?: number
    pulled?: number
    removed?: number
    blocked?: number
    archived?: number
    truncated?: boolean
    merges?: LedgerMerge[]
  },
): Promise<void> {
  const row: Omit<SyncLedgerRow, 'id' | 'at' | 'resolved'> = {
    projectId,
    kind,
    pushed: data.pushed ?? 0,
    pulled: data.pulled ?? 0,
    removed: data.removed ?? 0,
    blocked: data.blocked ?? 0,
    archived: data.archived ?? 0,
    truncated: data.truncated ?? false,
    merges: data.merges ?? [],
  }
  if (!hasAction(row)) return
  try {
    await db.syncLedger.add({ ...row, at: now(), resolved: false })
    await pruneLedger()
  } catch {
    /* 账本失败不影响同步 */
  }
}

/** 只留最近 KEEP 条，旧的删掉 */
async function pruneLedger(): Promise<void> {
  const ids = await db.syncLedger.orderBy('at').reverse().toArray()
  if (ids.length <= KEEP) return
  const stale = ids.slice(KEEP).map((r) => r.id!).filter((x) => x != null)
  if (stale.length) await db.syncLedger.bulkDelete(stale)
}

/** 按时间倒序取账本；指定项目则只看那本 */
export async function listLedger(projectId?: ID): Promise<SyncLedgerRow[]> {
  const all = await db.syncLedger.orderBy('at').reverse().toArray()
  return projectId == null ? all : all.filter((r) => r.projectId === projectId)
}

/** 还没处置的冲突条数（跨全书），给设置页角标用 */
export async function openConflictCount(): Promise<number> {
  // resolved 是布尔，Dexie 不能拿布尔当索引键（会 DataError），用 filter 扫描
  const rows = await db.syncLedger.filter((r) => !r.resolved).toArray()
  return rows.reduce((n, r) => n + r.merges.length, 0)
}

/** 批量处置的结果：本机想保留的字段、要采用云端的冲突数 */
export interface BatchDecision {
  /** key = projectId:gid，value = 要写回本机的字段（保留本机） */
  keepLocal: Array<{ projectId: ID; gid: string; tbl: string; patch: Record<string, unknown> }>
  /** 采用云端 / 无需处理的冲突数（直接标记已处置） */
  adoptCloud: number
}

/**
 * 把一批账目的冲突拆成「保留本机」和「采用云端」两组——纯函数，便于钉死批量行为。
 * 只有 direction 表带 local 值才能真正「保留本机」并重新推；其余表按采用云端处理。
 */
export function planBatch(rows: SyncLedgerRow[], decision: 'keep' | 'cloud'): BatchDecision {
  const out: BatchDecision = { keepLocal: [], adoptCloud: 0 }
  for (const r of rows) {
    if (r.resolved) continue
    for (const m of r.merges) {
      if (decision === 'keep' && m.tbl === 'direction' && m.local && Object.keys(m.local).length) {
        out.keepLocal.push({ projectId: r.projectId, gid: m.gid, tbl: m.tbl, patch: m.local })
      } else {
        out.adoptCloud += 1
      }
    }
  }
  return out
}

/** 把这些账目标记为已处置（批量操作完成后调用） */
export async function markResolved(ids: ID[]): Promise<void> {
  if (!ids.length) return
  await db.syncLedger.bulkUpdate(ids.map((key) => ({ key, changes: { resolved: true } })))
}

/** 一次处置全部未决冲突：返回本次处理了多少条冲突 */
export async function resolveAll(projectId?: ID): Promise<number> {
  let rows = await db.syncLedger.filter((r) => !r.resolved).toArray()
  if (projectId != null) rows = rows.filter((r) => r.projectId === projectId)
  const ids = rows.map((r) => r.id!).filter((x) => x != null)
  await markResolved(ids)
  return rows.reduce((n, r) => n + r.merges.length, 0)
}
