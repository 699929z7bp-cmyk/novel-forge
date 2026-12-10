import type { Table } from 'dexie'
import { db } from '../db/db'
import { notePendingDelete, pushPendingDeletes } from './sync'

/** 挂在 projectId 上的表（删除项目时要一起清掉） */
const BY_PROJECT = [
  'chapters',
  'worldDims',
  'goldenFingers',
  'characters',
  'factions',
  'terms',
  'volumes',
  'foreshadows',
  'constraints',
  'numericFacts',
  'dismissed',
  'benchmarks',
  'signals',
  'retention',
  'opsDaily',
  'trash',
  'relations',
  'timeline',
  'snapshots',
  'materials',
  'publishPlans',
  'annotations',
] as const

/**
 * 删项目 = 删这本书的一切。
 * 以前只删了 M0–M2 的表，M3/M4 加的表会留下孤儿数据，
 * 导出备份时跟着带出去，换机器导入又是一堆看不见的残渣。
 */
export async function deleteProject(id: number): Promise<void> {
  // 先记下 gid：删完 db.projects 里就没有这一行了，普通同步找不到它
  const before = await db.projects.get(id)
  if (before?.gid) notePendingDelete(id, before.gid)
  await db.transaction('rw', db.tables, async () => {
    for (const name of BY_PROJECT) {
      const table = (db as unknown as Record<string, Table>)[name]
      await table.where('projectId').equals(id).delete()
    }
    // 这两张表的主键就是 projectId
    await db.powerSystems.delete(id)
    await db.readers.delete(id)
    await db.direction.delete(id)
    await db.projects.delete(id)
  })
  // 云端也要把这本书收走；推不掉就留着，下一次联网由自动同步补上
  if (before?.gid) {
    try {
      await pushPendingDeletes()
    } catch {
      /* 离线：下次再说 */
    }
  }
}
