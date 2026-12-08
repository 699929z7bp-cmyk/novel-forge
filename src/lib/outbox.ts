/**
 * 待推送队列的出入口。
 *
 * 为什么不在 Dexie 钩子里直接写 outbox：钩子跑在写那一行的事务里，
 * 这时去写另一张表会因为「表不在本次事务范围」直接报错；把 outbox 塞进所有事务
 * 又等于给每次保存加一道锁。所以钩子只往内存里记，300ms 后统一落盘。
 *
 * 落盘失败（比如浏览器正在关）不抛：下一条改动会把它一起带进去，
 * 真丢了也只是这一笔晚到，下次改动仍会整行推上去。
 */
import { db } from '../db/db'
import { GID_TABLES, type GidTable } from '../db/gid'
import type { ID, OutboxRow } from '../db/types'

type Op = 'upsert' | 'delete'

interface Pending {
  projectId: ID
  tbl: GidTable
  gid: string
  op: Op
  at: number
}

const FLUSH_MS = 300
const buf = new Map<string, Pending>()
let timer: ReturnType<typeof setTimeout> | null = null
let paused = 0

const keyOf = (tbl: string, gid: string) => `${tbl}\u0000${gid}`

/** 记一笔改动。同一行的多次改动在缓冲里只留最后一条（op 以最后一次为准） */
export function noteChange(tbl: GidTable, projectId: ID, gid: string, op: Op, at = Date.now()): void {
  if (!gid || paused > 0) return
  const key = keyOf(tbl, gid)
  const cur = buf.get(key)
  buf.set(key, { projectId, tbl, gid, op, at: Math.max(at, cur?.at ?? 0) })
  if (!timer) timer = setTimeout(() => void flushOutbox(), FLUSH_MS)
  for (const fn of changeListeners) fn()
}

/** 暂停记账：整库导入时 2000 行会灌成 2000 条无意义 op，导入完由调用方决定怎么处理 */
export function pauseOutbox(): () => void {
  paused += 1
  return () => {
    paused = Math.max(0, paused - 1)
  }
}

/** 有人改了数据就喊一声。自动同步据此排一次推送；拉下来的写入被 pauseOutbox 挡着，不会自己喂自己 */
const changeListeners = new Set<() => void>()

export function onChange(fn: () => void): () => void {
  changeListeners.add(fn)
  return () => {
    changeListeners.delete(fn)
  }
}

export const pendingCount = () => buf.size

/** 把缓冲写进 outbox 表。已存在的同一行只更新 op/at，不追加第二条 */
export async function flushOutbox(): Promise<number> {
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
  if (!buf.size) return 0
  const batch = [...buf.values()]
  buf.clear()
  // projects 也在事务里：下面要按 gid 反查它的自增 id
  await db.transaction('rw', db.outbox, db.projects, async () => {
    for (const p of batch) {
      /* 项目自己这一行入库时自增 id 还没分配，钩子里只能记成 0；
         按 gid 反查回来，否则「按项目查队列」永远查不到它，项目改动就卡死在本机 */
      let projectId = p.projectId
      if (p.tbl === 'projects' && !projectId) {
        const proj = (await db.projects.where('gid').equals(p.gid).first()) as { id?: number } | undefined
        projectId = proj?.id ?? 0
      }
      const row = (await db.outbox.where('[tbl+gid]').equals([p.tbl, p.gid]).first()) as OutboxRow | undefined
      if (row?.id != null) {
        await db.outbox.update(row.id, { op: p.op, at: p.at, projectId })
      } else {
        await db.outbox.add({ projectId, tbl: p.tbl, gid: p.gid, op: p.op, at: p.at, tries: 0 })
      }
    }
  })
  return batch.length
}

/** 推成功后按 (tbl,gid) 删队列 */
export async function ackOutbox(items: Array<{ tbl: string; gid: string }>): Promise<number> {
  let n = 0
  await db.transaction('rw', db.outbox, async () => {
    for (const it of items) {
      const row = (await db.outbox.where('[tbl+gid]').equals([it.tbl, it.gid]).first()) as OutboxRow | undefined
      if (row?.id != null) {
        await db.outbox.delete(row.id)
        n += 1
      }
    }
  })
  return n
}

let installed = false

/** 挂到 22 张表的 creating/updating/deleting 上；重复调用无副作用 */
export function installOutboxHooks(): void {
  if (installed) return
  installed = true
  const pidOf = (tbl: GidTable, obj: { projectId?: ID; id?: ID }): ID => (tbl === 'projects' ? (obj.id ?? 0) : (obj.projectId ?? 0))
  for (const tbl of GID_TABLES) {
    const table = db.table(tbl)
    table.hook('creating', (_pk, obj) => {
      const row = obj as { gid?: string; projectId?: ID; id?: ID; updatedAt?: number }
      if (row.gid) noteChange(tbl, pidOf(tbl, row), row.gid, 'upsert', row.updatedAt)
    })
    table.hook('updating', (mods, _pk, obj) => {
      const row = obj as { gid?: string; projectId?: ID; id?: ID; updatedAt?: number }
      const at = (mods as { updatedAt?: number }).updatedAt ?? row.updatedAt
      if (row.gid) noteChange(tbl, pidOf(tbl, row), row.gid, 'upsert', at)
    })
    table.hook('deleting', (_pk, obj) => {
      const row = obj as { gid?: string; projectId?: ID; id?: ID }
      if (row?.gid) noteChange(tbl, pidOf(tbl, row), row.gid, 'delete')
    })
  }
}



