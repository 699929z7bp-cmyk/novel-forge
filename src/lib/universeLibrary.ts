import { db } from '../db/db'
import type { ID, Project } from '../db/types'

/**
 * 跨书共用设定库（U-5）。
 *
 * 先说清它**不是**什么：不是「改一处、两本同时变」的实时同步。
 * 实时同步要处理两条冲突线（两边各改一个字、删了对方还在引用的条目），
 * 那是有云端的协作产品才付得起的成本；这里做的是**带进来**：
 * 从同系列（同一个 `universeId`）的另一本书里挑条目，复制一份到这本书，
 * 名字重的自动跳过，进完整事务，可撤销；带进来之后各改各的，互不牵连。
 *
 * 这样作者写续作的第一次落地是「三十条名词不用重抄」，而不是「两个库开始打架」。
 */

/** 能带入的四类设定：都有「名字」这一列，重名才判得出来 */
export const LIB_TABLES = ['terms', 'factions', 'goldenFingers', 'worldDims'] as const
export type LibTable = (typeof LIB_TABLES)[number]

export const LIB_LABEL: Record<LibTable, string> = {
  terms: '名词表',
  factions: '势力',
  goldenFingers: '金手指',
  worldDims: '世界观',
}

/** 名字在哪一列：世界观维度叫 dimension，别的一律 name */
const NAME_FIELD: Record<LibTable, string> = {
  terms: 'name',
  factions: 'name',
  goldenFingers: 'name',
  worldDims: 'dimension',
}

export interface LibEntry {
  table: LibTable
  id: ID
  name: string
  /** 列表里那行小字：类型 / 定义摘要，帮作者认出是哪条 */
  sub: string
  /** 这本书里已经有同名条目：默认不勾，也不允许勾 */
  exists: boolean
}

export interface LibSource {
  projectId: ID
  title: string
  entries: LibEntry[]
}

type Row = Record<string, unknown>

const storeOf = (table: LibTable) =>
  (db as unknown as Record<string, { where: (k: string) => { equals: (v: unknown) => { toArray: () => Promise<Row[]> } } }>)[table]

const trim = (v: unknown) => String(v ?? '').trim()

/** 这本书所在的系列里，还有哪些书（去掉自己；没挂系列就是空） */
export async function seriesBooks(projectId: ID): Promise<{ project: Project; universeId: ID }[]> {
  const me = await db.projects.get(projectId)
  const uid = me?.universeId
  if (!uid) return []
  const all = await db.projects.toArray()
  return all
    .filter((p) => p.id != null && p.id !== projectId && p.universeId === uid)
    .map((p) => ({ project: p, universeId: uid }))
}

/**
 * 读一本书的可带入条目，并标出「当前书里已经有同名」。
 * 同名判重按 trim 后精确比 —— 模糊比会把「青云宗」和「青云剑宗」判成同一条。
 */
export async function libraryOf(projectId: ID, sourceProjectId: ID): Promise<LibEntry[]> {
  const out: LibEntry[] = []
  for (const table of LIB_TABLES) {
    const st = storeOf(table)
    if (!st) continue
    const [srcRows, mineRows] = await Promise.all([
      st.where('projectId').equals(sourceProjectId).toArray(),
      st.where('projectId').equals(projectId).toArray(),
    ])
    const mine = new Set(mineRows.map((r) => trim(r[NAME_FIELD[table]])))
    for (const r of srcRows) {
      const name = trim(r[NAME_FIELD[table]])
      if (!name || r.id == null) continue
      out.push({
        table,
        id: Number(r.id),
        name,
        sub:
          table === 'terms'
            ? [trim(r.kind), trim(r.definition)].filter(Boolean).join(' · ').slice(0, 40)
            : table === 'factions'
              ? trim(r.type)
              : table === 'goldenFingers'
                ? trim(r.ability).slice(0, 40)
                : trim(r.content).slice(0, 40),
        exists: mine.has(name),
      })
    }
  }
  const order = new Map(LIB_TABLES.map((t, i) => [t, i]))
  return out.sort((a, b) => {
    const d = (order.get(a.table) ?? 0) - (order.get(b.table) ?? 0)
    return d !== 0 ? d : a.name.localeCompare(b.name, 'zh-CN')
  })
}

export interface CopyResult {
  added: number
  skipped: number
  undo: () => Promise<number>
}

/**
 * 把选中的条目复制到当前书。
 *
 * 三条纪律：
 *   1. 单事务：要么全进，要么一条不进（半截导入比没导入更难收拾）
 *   2. 重名跳过：同名条目不会被复制成两条（作者会以为系统坏了）
 *   3. 可撤销：返回 undo，删掉这次新建的行；带进来的行本身没有历史（它不是改，是新增）
 */
export async function copyEntries(projectId: ID, picks: { table: LibTable; id: ID }[]): Promise<CopyResult> {
  const created: { table: LibTable; id: ID }[] = []
  let skipped = 0
  if (!picks.length) return { added: 0, skipped: 0, undo: async () => 0 }

  for (const table of LIB_TABLES) {
    const mine = picks.filter((p) => p.table === table)
    if (!mine.length) continue
    const st = storeOf(table) as unknown as {
      where: (k: string) => { equals: (v: unknown) => { toArray: () => Promise<Row[]> } }
      get: (id: ID) => Promise<Row | undefined>
      add: (r: Row) => Promise<ID>
      bulkAdd: (r: Row[]) => Promise<unknown>
    }
    const existing = await st.where('projectId').equals(projectId).toArray()
    const names = new Set(existing.map((r) => trim(r[NAME_FIELD[table]])))
    const rows: Row[] = []
    for (const p of mine) {
      const src = await st.get(p.id)
      if (!src) {
        skipped++
        continue
      }
      const name = trim(src[NAME_FIELD[table]])
      if (!name || names.has(name)) {
        skipped++
        continue
      }
      names.add(name)
      const { id: _drop, ...rest } = src as Row & { id?: ID }
      void _drop
      rows.push({
        ...rest,
        projectId,
        gid: crypto.randomUUID(),
        createdAt: Date.now(),
        updatedAt: Date.now(),
        // 势力关系里的 id 锚是源书那边的行号，带过来必须清掉，
        // 让进页面时那次迁移按名字重新锚（否则指到这本书里毫不相干的一条）
        ...(table === 'factions' ? { alliesId: undefined, enemiesId: undefined } : {}),
      })
    }
    if (!rows.length) continue
    await db.transaction('rw', db.table(table), async () => {
      for (const r of rows) {
        const id = (await st.add(r)) as ID
        created.push({ table, id })
      }
    })
  }

  return {
    added: created.length,
    skipped,
    undo: async () => {
      let n = 0
      for (const c of created) {
        const t = (db as unknown as Record<string, { delete: (id: ID) => Promise<unknown> }>)[c.table]
        if (!t) continue
        await t.delete(c.id)
        n++
      }
      return n
    },
  }
}
