import { db } from '../db/db'
import { countWords } from './rules'
import { useApp } from '../store/app'

const TABLES = [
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
  'relations',
  'timeline',
  'snapshots',
  'materials',
  'publishPlans',
  'annotations',
  'universes',
  'members',
  'contracts',
] as const

type TableName = (typeof TABLES)[number]

/**
 * 只存本机、不进备份的四张表（P1-B 护栏依然有效：加表必须落在 TABLES 或这里）。
 * outbox 是这台机器还没发出去的动作，syncMeta 是这台机器拉到哪了——
 * 把水位搬到另一台机器会让它少拉一段，宁可从 0 重拉。
 * chapterMeta 是从正文派生的投影，换台机器会按那边的章重建，不进备份。
 */
export const LOCAL_ONLY = ['outbox', 'syncMeta', 'localBackups', 'chapterMeta'] as const

export const BACKUP_APP = 'novel-forge'

export interface BackupPayload {
  app: string
  version: number
  exportedAt: string
  data: Record<TableName, unknown[]>
}

export interface BackupStats {
  projects: number
  chapters: number
  words: number
}

export async function buildBackup(): Promise<BackupPayload> {
  const data = {} as Record<TableName, unknown[]>
  for (const name of TABLES) {
    data[name] = await (db.table(name) as { toArray: () => Promise<unknown[]> }).toArray()
  }
  return {
    app: BACKUP_APP,
    version: 1,
    exportedAt: new Date().toISOString(),
    data,
  }
}

const stampOf = (d = new Date()): string => d.toISOString().slice(0, 16).replace(/[-:T]/g, '')

/**
 * 全库导出成 JSON。prefix 用来区分「手动备份」和「导入前自动备份」，
 * 后者文件名带 before-import，出事了能一眼认出该用哪一份。
 */
export async function exportBackup(prefix = 'novel-forge-backup'): Promise<string> {
  const payload = await buildBackup()
  const name = `${prefix}-${stampOf()}.json`
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  // 记一笔导出时间：总览和顶栏都读 store 里的这一个值，数据只在本机，这是唯一的后悔药
  useApp.getState().setLastExport(Date.now())
  return name
}

/** 导入体积上限：再大的 JSON 在主线程 parse 会把页面冻住几十秒，宁可先在门口拒掉 */
export const MAX_IMPORT_BYTES = 100 * 1024 * 1024

/** 只读文件、不动库：UI 先拿它算「要覆盖多少」，再决定导不导 */
export async function readBackupFile(file: File): Promise<BackupPayload> {
  if (file.size > MAX_IMPORT_BYTES) {
    const mb = Math.round(file.size / 1024 / 1024)
    throw new Error(
      `这份备份 ${mb}MB，超过 ${MAX_IMPORT_BYTES / 1024 / 1024}MB 上限，没敢读（读起来会卡死页面）。先确认选对了文件。`,
    )
  }
  const text = await file.text()
  let payload: BackupPayload
  try {
    payload = JSON.parse(text) as BackupPayload
  } catch {
    throw new Error('文件不是合法 JSON')
  }
  if (payload.app !== BACKUP_APP || !payload.data) {
    throw new Error('不是本软件导出的备份文件')
  }
  // 只校验到「这一层是不是数组」就够拦住半截文件：缺表的旧备份照常放行，
  // 但把对象或字符串当表灌进库，会在库已经清空之后才在页面上炸开。
  for (const name of TABLES) {
    const rows = (payload.data as Record<string, unknown>)[name]
    if (rows !== undefined && rows !== null && !Array.isArray(rows)) {
      throw new Error(`备份里的 ${name} 不是列表，文件可能损坏`)
    }
  }
  if (payload.version != null && typeof payload.version !== 'number') {
    throw new Error('备份的版本号不合法')
  }
  return payload
}

/** 备份包里有什么：项目数 / 章数 / 正文字数 */
export function statsOf(payload: BackupPayload): BackupStats {
  const projects = Array.isArray(payload.data.projects) ? payload.data.projects.length : 0
  const rows = Array.isArray(payload.data.chapters) ? (payload.data.chapters as Array<{ content?: string }>) : []
  const words = rows.reduce((s, r) => s + countWords(String(r.content ?? '')), 0)
  return { projects, chapters: rows.length, words }
}

/**
 * 覆盖式写入：清空全部表再灌。调用方必须先做好「当前库已备份」这一步。
 * 每写完一张表回报一次进度——整库事务不能中途让出（Dexie 会把事务提前提交），
 * 所以进度只能按表走；2000 章的 22 张表足够让用户看见「在动」。
 */
export async function applyBackup(
  payload: BackupPayload,
  onProgress?: (done: number, total: number, table: string) => void,
): Promise<{ projects: number }> {
  const total = TABLES.length
  let done = 0
  await db.transaction('rw', db.tables, async () => {
    for (const name of TABLES) {
      const table = db.table(name)
      await table.clear()
      const rows = payload.data[name]
      if (Array.isArray(rows) && rows.length) await table.bulkAdd(rows)
      done += 1
      onProgress?.(done, total, name)
    }
  })
  return { projects: await db.projects.count() }
}

