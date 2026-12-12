import type { Table } from 'dexie'
import { db } from '../db/db'
import { notePendingDelete, pushPendingDeletes } from './sync'
import { TRASH_DAYS } from './trash'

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
/** 软删：只打标记进回收站，数据原样留着、可恢复；不推云端删除 */
export async function softDeleteProject(id: number): Promise<void> {
  await db.projects.update(id, { deletedAt: Date.now() })
}

/** 恢复：清掉软删标记，书回到列表 */
export async function restoreProject(id: number): Promise<void> {
  await db.projects.update(id, { deletedAt: null })
}

/** 启动时清掉超过保留期的软删项目，走彻底删除级联清空 */
export async function purgeExpiredProjects(days = TRASH_DAYS): Promise<number> {
  const cutoff = Date.now() - days * 86400000
  const stale = await db.projects
    .toArray()
    .then((rows) => rows.filter((p) => p.deletedAt && p.deletedAt < cutoff))
  let n = 0
  for (const p of stale) {
    await deleteProject(p.id!)
    n++
  }
  return n
}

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

/**
 * 单本导出：把一本书的项目行 + 它名下各表数据打包成 JSON 下载。
 * 只导出、不导入；用于单独备份某本书、换机器存档。表清单与删除级联一致，
 * 不会漏 M3/M4 后加的表。
 */
export async function exportProjectJson(id: number): Promise<string> {
  const project = await db.projects.get(id)
  if (!project) throw new Error('找不到这本书')
  const data: Record<string, unknown[]> = {}
  for (const name of BY_PROJECT) {
    const table = (db as unknown as Record<string, Table>)[name]
    data[name] = await table.where('projectId').equals(id).toArray()
  }
  // 这三张表主键就是 projectId，不走 projectId 索引
  for (const name of ['powerSystems', 'readers', 'direction'] as const) {
    const row = await (db as unknown as Record<string, Table>)[name].get(id)
    data[name] = row ? [row] : []
  }
  const payload = {
    app: 'novel-forge',
    kind: 'project',
    version: 1,
    exportedAt: new Date().toISOString(),
    project,
    data,
  }
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')
  const safe = (project.title || 'book').replace(/[\\/:*?"<>|]/g, '')
  const name = `${safe}-${stamp}.json`
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  return name
}
