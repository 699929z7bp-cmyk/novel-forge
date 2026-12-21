import { db, now } from '../db/db'
import type { ID, SettingHistoryRow, SettingTableName } from '../db/types'

/**
 * 设定改动历史（B3-8）。
 *
 * 只做三件事：记、看、回滚。不做「协同合并」，也不做「谁在什么时候想了什么」。
 *
 * 粒度是「一次落库」，不是「一个按键」：输入框 350ms 防抖后落一次，就留一版。
 * 每条设定只留最近 20 版——设定不是正文，20 版足够覆盖「改坏了想退回去」，
 * 再多只会让 IndexedDB 里躺着一堆没人看的 JSON。
 *
 * 存的是整行 JSON（before / after），不是 diff：
 * 回滚要的是「那一版完整长什么样」，拼 diff 一旦漏一个字段就会写出半条脏数据。
 */

export const HISTORY_LIMIT = 20

/**
 * 连续改同一个字段（打字 / 拖滑块）多久并成一版。
 *
 * 350ms 防抖只挡住按键，挡不住「一句话分三次补完」：
 * 输入框里改一个词、停手、再改一个词，历史里就是三四版几乎一样的 JSON，
 * 20 版的额度三个字段就吃光了。作者想退回到「改之前」，却只剩一堆中间态。
 */
export const MERGE_WINDOW_MS = 120_000

export interface HistoryEntry {
  id: ID
  at: number
  actor: string
  action: string
  before: Record<string, unknown>
  after: Record<string, unknown>
  /** 这次改了哪些字段（中文标签由调用方给，这里只存 key） */
  fields: string[]
}

const safeParse = (s: string): Record<string, unknown> => {
  try {
    const v = JSON.parse(s)
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** 谁改的：优先登录名，其次本机身份，最后「本机」 */
export function currentActor(): string {
  try {
    const user = localStorage.getItem('nf:sync-user')
    if (user) return user
    const role = localStorage.getItem('nf:active-role')
    if (role) return `本机·${role}`
  } catch {
    /* 隐私模式读不到，就用兜底 */
  }
  return '本机'
}

/** 变化的字段 key（不含 updatedAt / gid 这类噪音） */
export function changedFields(before: Record<string, unknown>, after: Record<string, unknown>): string[] {
  const skip = new Set(['updatedAt', 'createdAt', 'gid', 'id'])
  const keys = new Set([...Object.keys(before), ...Object.keys(after)])
  const out: string[] = []
  for (const k of keys) {
    if (skip.has(k)) continue
    const a = before[k]
    const b = after[k]
    const same = JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
    if (!same) out.push(k)
  }
  return out
}

/**
 * 记一版。`before` 是落库前的整行，`after` 是这次写进去的整行。
 * 内容没变（比如只动了 updatedAt）就不记，免得历史里全是空版本。
 */
export async function recordHistory(
  table: SettingTableName | string,
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
  action?: string,
  /** 0 = 不合并。测试要精确数版本时传 0 */
  mergeWindowMs: number = MERGE_WINDOW_MS,
): Promise<void> {
  const b = before ?? {}
  const a = after ?? {}
  const fields = changedFields(b, a)
  if (!fields.length) return
  const rowId = Number(a.id ?? b.id ?? 0)
  const projectId = Number(a.projectId ?? b.projectId ?? 0)
  if (!rowId || !projectId) return
  const t = now()
  const who = currentActor()
  const act = action ?? (Object.keys(b).length === 0 ? '新建' : Object.keys(a).length === 0 ? '删除' : '修改')

  // 同一条、同一批字段、2 分钟内的连续「修改」并进上一版：
  // before 保留第一次改之前的样子，after 跟到最新 —— 回滚目标不变，中间态不再刷版
  if (mergeWindowMs > 0 && act === '修改') {
    const all = await db.settingHistory.filter((r) => r.table === table && r.rowId === rowId).sortBy('at')
    const last = all[all.length - 1]
    // 同一条、同一批字段、2 分钟内、**同一个人**才并版。
    // 少了 actor 这一条会出真错：A 改完 B 接着改，B 的改动被并进 A 那一版，
    // 历史里既看不到 B 动过，也没法只退 B 那一下。
    if (last?.id != null && last.action === '修改' && last.actor === who && t - last.at <= mergeWindowMs) {
      const prevFields = changedFields(safeParse(last.before), safeParse(last.after))
      const sameSet = prevFields.length === fields.length && prevFields.every((k) => fields.includes(k))
      if (sameSet) {
        await db.settingHistory.update(last.id, { after: JSON.stringify(a), at: t, updatedAt: t })
        return
      }
    }
  }

  await db.settingHistory.add({
    projectId,
    table,
    rowId,
    before: JSON.stringify(b),
    after: JSON.stringify(a),
    actor: who,
    action: act,
    at: t,
    createdAt: t,
    updatedAt: t,
  } as SettingHistoryRow)
  await trimHistory(table, rowId)
}

/** 只留最近 20 版，多的从最老的开始删 */
async function trimHistory(table: string, rowId: ID): Promise<void> {
  const all = await db.settingHistory.filter((r) => r.table === table && r.rowId === rowId).sortBy('at')
  if (all.length <= HISTORY_LIMIT) return
  const drop = all.slice(0, all.length - HISTORY_LIMIT)
  await db.settingHistory.bulkDelete(drop.map((r) => r.id!).filter((x) => x != null))
}

export interface ActorTally {
  actor: string
  /** 这个人在这条设定上留了几版 */
  n: number
  /** 最后一次动手的时间（同票数时按谁最近排前面） */
  latest: number
}

/**
 * 历史里出现过哪些人、各几版（第 8 批 #14）。
 *
 * 一条设定被两个人改过之后，「这版是谁动的」比「一共几版」重要得多：
 * 前面那个人改坏的地方，常常要靠筛出他的几版才退得准。
 */
export function actorsOf(entries: readonly HistoryEntry[]): ActorTally[] {
  const map = new Map<string, ActorTally>()
  for (const e of entries) {
    const k = e.actor || '本机'
    const cur = map.get(k)
    if (cur) {
      cur.n++
      cur.latest = Math.max(cur.latest, e.at)
    } else {
      map.set(k, { actor: k, n: 1, latest: e.at })
    }
  }
  return [...map.values()].sort((a, b) => b.n - a.n || b.latest - a.latest)
}

/** 筛某人：空 / null / 'all' 都是「全部」，不做真假值猜测 */
export function filterByActor(entries: readonly HistoryEntry[], actor: string | null | undefined): HistoryEntry[] {
  if (!actor || actor === 'all') return [...entries]
  return entries.filter((e) => (e.actor || '本机') === actor)
}

export async function historyOf(table: string, rowId: ID): Promise<HistoryEntry[]> {
  const rows = await db.settingHistory.filter((r) => r.table === table && r.rowId === rowId).sortBy('at')
  return rows
    .map((r) => ({
      id: r.id!,
      at: r.at,
      actor: r.actor,
      action: r.action,
      before: safeParse(r.before),
      after: safeParse(r.after),
      fields: changedFields(safeParse(r.before), safeParse(r.after)),
    }))
    .reverse()
}

/**
 * 回滚：把这一版之前的整行写回去。
 * 先记一版「回滚」（before = 当前、after = 目标），这样回滚本身也能再回滚一次。
 */
export async function rollbackTo(entryId: ID, table: SettingTableName | string): Promise<boolean> {
  const entry = await db.settingHistory.get(entryId)
  if (!entry) return false
  const target = safeParse(entry.before)
  if (!target.id) return false
  const tableRef = (db as unknown as Record<string, { get: (id: ID) => Promise<unknown>; put: (v: unknown) => Promise<unknown> }>)[
    table
  ]
  if (!tableRef) return false
  const cur = (await tableRef.get(Number(target.id))) as Record<string, unknown> | undefined
  if (cur) await recordHistory(table, cur, target, '回滚')
  await tableRef.put({ ...target, updatedAt: now() })
  return true
}
