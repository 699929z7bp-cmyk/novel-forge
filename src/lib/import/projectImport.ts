/**
 * 单本交接包的全表落地。
 *
 * 三条硬规矩：
 * ① 认 gid：同一份包再导一次，落到同一本书，不新建第二本；
 * ② 只补不覆盖：本地已有同 gid 的行就跳过，导入永远不静默改掉现有内容；
 * ③ 引用重映射：本地自增 id 会变，人物 / 章节的引用必须跟着换，
 *    否则细纲里的人物、快照里的章节会指向别人。
 */
import { db, now } from '../../db/db'
import { newGid } from '../../db/gid'
import type { ID, Project } from '../../db/types'
import { pauseOutbox } from '../outbox'
import { seedOutbox } from '../sync'
import { PROJECT_IMPORT_ORDER, PROJECT_KEYED_TABLES } from '../projectTables'
import { sanitizeVolumeRow } from '../volumes'
import type { ImportedProject, ImportedRow } from './projectJson'

export interface ProjectImportResult {
  projectId: ID
  title: string
  created: boolean
  /** 实际新写入的行数 */
  imported: number
  /** 因为同 gid 已存在而跳过的行数 */
  skipped: number
  /** 主键是 projectId 的几张表（方向 / 读者 / 力量体系）落地了几张 */
  keyed: number
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const num = (v: unknown, fallback = 0): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

const stripLocal = (row: ImportedRow): ImportedRow => {
  const { id: _id, projectId: _projectId, ...rest } = row
  return rest
}

/** 标题重名时加「（导入）」，并保证只加一次 */
async function uniqueTitle(base: string): Promise<string> {
  const clean = base.trim().slice(0, 60) || '导入的书'
  const taken = new Set((await db.projects.toArray()).map((p) => p.title.trim()))
  if (!taken.has(clean)) return clean
  const marked = clean.endsWith('（导入）') ? clean : `${clean}（导入）`
  if (!taken.has(marked)) return marked
  for (let i = 2; i < 100; i += 1) {
    const next = `${clean}（导入 ${i}）`
    if (!taken.has(next)) return next
  }
  return `${clean}（导入 ${Date.now()}）`
}

/**
 * 把解析好的 kind:'project' 包落库。调用方已经完成格式校验。
 * 不抛「要不要覆盖」：同 gid 走合并，本地已有的行一律不动。
 */
export async function importProjectData(d: ImportedProject): Promise<ProjectImportResult> {
  const t = now()
  const gid = (d.gid ?? '').trim()
  const existing = gid ? await db.projects.where('gid').equals(gid).first() : undefined
  let projectId = existing?.id
  let created = false
  let title = existing?.title ?? d.title

  if (projectId == null) {
    const raw = d.projectRow ?? {}
    title = await uniqueTitle(d.title || str(raw.title))
    const project = {
      ...stripLocal(raw),
      title,
      // 本机的宇宙 id 不能跟着包走：目标机器不一定有那个宇宙，宁可先不挂
      universeId: undefined,
      createdAt: num(raw.createdAt, t) || t,
      updatedAt: num(raw.updatedAt, t) || t,
      ...(gid ? { gid } : {}),
    } as Project
    projectId = (await db.projects.add(project)) as number
    created = true
  }

  const idMap = new Map<string, Map<number, number>>()
  const remember = (table: string, oldId: unknown, newId: unknown) => {
    const oldN = Number(oldId)
    const newN = Number(newId)
    if (!Number.isFinite(oldN) || !Number.isFinite(newN)) return
    if (!idMap.has(table)) idMap.set(table, new Map())
    idMap.get(table)!.set(oldN, newN)
  }
  const mapped = (table: string, value: unknown): ID | undefined => {
    const n = Number(value)
    if (!Number.isFinite(n)) return undefined
    return idMap.get(table)?.get(n)
  }

  const remapReferences = (table: string, row: ImportedRow): ImportedRow => {
    if (table === 'chapters' && Array.isArray(row.characterIds)) {
      return {
        ...row,
        characterIds: row.characterIds
          .map((x) => mapped('characters', x))
          .filter((x): x is ID => typeof x === 'number'),
      }
    }
    if (table === 'volumes' && Array.isArray(row.characterIds)) {
      return {
        ...row,
        characterIds: row.characterIds
          .map((x) => mapped('characters', x))
          .filter((x): x is ID => typeof x === 'number'),
      }
    }
    if (table === 'relations') {
      return { ...row, fromId: mapped('characters', row.fromId) ?? 0, toId: mapped('characters', row.toId) ?? 0 }
    }
    if (table === 'snapshots') {
      return { ...row, chapterId: mapped('chapters', row.chapterId) ?? 0 }
    }
    if (table === 'trash' && row.chapter && typeof row.chapter === 'object') {
      const chapter = row.chapter as ImportedRow
      return {
        ...row,
        chapter: {
          ...chapter,
          characterIds: Array.isArray(chapter.characterIds)
            ? chapter.characterIds.map((x) => mapped('characters', x)).filter((x): x is ID => typeof x === 'number')
            : [],
        },
      }
    }
    return row
  }

  let imported = 0
  let skipped = 0
  let keyed = 0
  const resume = pauseOutbox()
  try {
    await db.transaction('rw', db.tables, async () => {
      for (const tableName of PROJECT_IMPORT_ORDER) {
        const table = db.table(tableName)
        const rows = d.tables[tableName] ?? []
        if ((PROJECT_KEYED_TABLES as readonly string[]).includes(tableName)) {
          // 主键就是 projectId：一本一行。已有就不动，避免把本地正在用的方向覆盖成备份里的旧版
          const exists = await table.get(projectId)
          if (exists) {
            skipped += rows.length
            continue
          }
          const row = rows[0]
          if (!row) continue
          const gidOfRow = str(row.gid) || newGid()
          const clean = stripLocal(row)
          await table.put({ ...clean, projectId, gid: gidOfRow } as never)
          imported += 1
          keyed += 1
          continue
        }

        for (const row of rows) {
          const oldId = row.id
          let gidOfRow = str(row.gid)
          let existingRow: (ImportedRow & { id?: ID; projectId?: ID }) | undefined
          if (gidOfRow) {
            existingRow = (await table.where('gid').equals(gidOfRow).first()) as (ImportedRow & { id?: ID; projectId?: ID }) | undefined
          }
          if (existingRow) {
            if (existingRow.projectId === projectId) {
              remember(tableName, oldId, existingRow.id)
              skipped += 1
              continue
            }
            // 同 gid 属于另一本书：不抢身份，给这一行换新 gid
            gidOfRow = newGid()
          }
          let clean: ImportedRow = remapReferences(tableName, stripLocal(row))
          // 卷记录落库前再过一道字段类型兜底：外部坏 JSON 缺字段 / 类型异常时不崩、不写脏值
          if (tableName === 'volumes') clean = sanitizeVolumeRow(clean) as unknown as ImportedRow
          const written = { ...clean, projectId, ...(gidOfRow ? { gid: gidOfRow } : {}) }
          const newId = await table.add(written as never)
          remember(tableName, oldId, newId)
          imported += 1
        }
      }
    })
  } finally {
    resume()
  }

  // 导入不进 outbox 钩子（避免几千条重复动作）；这里统一补一次队列，
  // 下轮自动同步把整本书推上去。opId 幂等，多推一次不会重复。
  if (imported > 0) await seedOutbox(projectId)

  return { projectId, title, created, imported, skipped, keyed }
}
