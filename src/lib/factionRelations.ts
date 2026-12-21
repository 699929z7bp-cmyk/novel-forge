import { db, now } from '../db/db'
import type { ID } from '../db/types'
import { recordHistory } from './settingHistory'

/**
 * 势力关系的 id 锚（U-1）。
 *
 * 问题长什么样：`allies` / `enemies` 存的是名字。作者把「青云宗」改成「青云剑宗」，
 * 别的势力里那句「盟友：青云宗」原地不动 —— 关系图上的线一夜之间没了，
 * 自检也看不出来（它只比名字在不在表里）。
 *
 * 所以改成双写：名字继续留着（导出、AI 提示词、图上那两个字都要它），
 * 同时存 id 当锚；改名走级联，把引用处的名字一起改，id 天然不变。
 *
 * 三条纪律：
 *   1. 迁移幂等：跑多少遍结果一样，不产生历史噪音
 *   2. 认不出的名字不删：留在 allies 里交给自检报「势力表里没有」
 *   3. 级联要留历史：改名连带改别人，必须能回滚
 */

export interface FactionLite {
  id?: ID
  name: string
  allies?: string[]
  enemies?: string[]
  alliesId?: ID[]
  enemiesId?: ID[]
  [k: string]: unknown
}

export interface CharacterLite {
  id?: ID
  name?: string
  faction?: string
  factionId?: ID
  [k: string]: unknown
}

const norm = (s: unknown) => String(s ?? '').trim()
const sameIds = (a?: ID[], b?: ID[]) => {
  const x = a ?? []
  const y = b ?? []
  return x.length === y.length && x.every((v, i) => v === y[i])
}

/** 名字 → id。同名只认第一条，和自检的 owner 口径一致 */
export function factionNameIndex(rows: FactionLite[]): Map<string, ID> {
  const m = new Map<string, ID>()
  for (const r of rows) {
    const n = norm(r.name)
    if (!n || r.id == null) continue
    if (!m.has(n)) m.set(n, r.id)
  }
  return m
}

/** 名字列表 → id 列表：对不上的直接丢掉（名字仍留在数组里，由自检去报） */
export function idsOf(names: string[] | undefined, idx: Map<string, ID>): ID[] {
  const out: ID[] = []
  for (const raw of names ?? []) {
    const id = idx.get(norm(raw))
    if (id != null && !out.includes(id)) out.push(id)
  }
  return out
}

/**
 * 单行对齐：作者改了「盟友 / 敌对」的名字之后，把这一行的 id 锚一起重算。
 *
 * 为什么必须有这一步：迁移只补一次像，名字是作者随时在改的。
 * 少了它，id 数组会停在上一版 —— 关系图按 id 优先解析，就会少画一条边，
 * 而库里名字明明是对的（b4 实测：加完「魔教」盟友，图上「盟友 2 条」变 1 条）。
 */
export async function syncFactionIds(rowId: ID): Promise<void> {
  const row = (await db.factions.get(rowId)) as unknown as (FactionLite & { projectId?: ID }) | undefined
  if (!row) return
  const pid = Number(row.projectId ?? 0)
  if (!pid) return
  const facs = (await db.factions.where('projectId').equals(pid).toArray()) as unknown as FactionLite[]
  const idx = factionNameIndex(facs)
  const alliesId = idsOf(row.allies, idx)
  const enemiesId = idsOf(row.enemies, idx)
  if (sameIds(row.alliesId, alliesId) && sameIds(row.enemiesId, enemiesId)) return
  // 不算一次「修改」：历史里该记的是作者动的那笔，锚只是跟着走的影子
  await db.factions.update(rowId, { alliesId, enemiesId } as never)
}

export interface CascadeResult {
  /** 被改到关系的势力条数 */
  factions: number
  /** 被改到阵营的人物条数 */
  characters: number
  /** 一共改写了几处关系引用（盟友 + 敌对） */
  relations: number
}

/**
 * 整本项目补 id（幂等）。新导入的书、老数据、外部导入都走这一条。
 * 只读名字算 id，不动名字本身 —— 迁移不该改用户的字。
 */
export async function migrateFactionRelationIds(projectId: ID): Promise<number> {
  if (!projectId) return 0
  const facs = (await db.factions.where('projectId').equals(projectId).toArray()) as unknown as FactionLite[]
  if (!facs.length) {
    // 一条势力都没有：任何 factionId 都是过期锚，清掉（名字留着，作者可能是手输的）
    const chars0 = (await db.characters.where('projectId').equals(projectId).toArray()) as unknown as CharacterLite[]
    let n0 = 0
    for (const c of chars0) {
      if (c.id == null || c.factionId == null) continue
      await db.characters.update(c.id, { factionId: undefined } as never)
      n0++
    }
    return n0
  }
  const idx = factionNameIndex(facs)
  const t = now()
  let touched = 0

  for (const f of facs) {
    if (f.id == null) continue
    const alliesId = idsOf(f.allies, idx)
    const enemiesId = idsOf(f.enemies, idx)
    if (sameIds(f.alliesId, alliesId) && sameIds(f.enemiesId, enemiesId)) continue
    await db.factions.update(f.id, { alliesId, enemiesId, updatedAt: t } as never)
    touched++
  }

  const chars = (await db.characters.where('projectId').equals(projectId).toArray()) as unknown as CharacterLite[]
  for (const c of chars) {
    if (c.id == null) continue
    const nm = norm(c.faction)
    const want = nm ? idx.get(nm) : undefined
    if ((c.factionId ?? undefined) === want) continue
    // 名字清空了就把锚一起清掉；名字认不出则留空，等作者改对名字
    await db.characters.update(c.id, { factionId: want, updatedAt: t } as never)
    touched++
  }
  return touched
}

/**
 * 势力改名级联：把别处的旧名换成新名，并重算 id。
 *
 * 为什么要连 alliesId 一起重算：级联改完名字后，别人的 ids 仍然指向同一条势力
 * （id 没变），所以不用动；只有「旧名和新名同时出现过」这种去重场景才会变。
 */
export async function cascadeFactionRename(
  projectId: ID,
  oldName: string,
  newName: string,
): Promise<CascadeResult> {
  const from = norm(oldName)
  const to = norm(newName)
  const out: CascadeResult = { factions: 0, characters: 0, relations: 0 }
  if (!projectId || !from || !to || from === to) return out

  const facs = (await db.factions.where('projectId').equals(projectId).toArray()) as unknown as FactionLite[]
  const idx = factionNameIndex(facs)
  const t = now()

  for (const f of facs) {
    if (f.id == null) continue
    let replaced = 0
    const fix = (list?: string[]) => {
      let hit = 0
      const next: string[] = []
      const seen = new Set<string>()
      for (const raw of list ?? []) {
        const nm = norm(raw)
        if (!nm) continue
        const final = nm === from ? to : nm
        if (nm === from) hit++
        if (seen.has(final)) continue
        seen.add(final)
        next.push(final)
      }
      replaced += hit
      return { next, hit }
    }
    const a = fix(f.allies)
    const e = fix(f.enemies)
    if (!a.hit && !e.hit) continue

    const after = {
      ...f,
      allies: a.next,
      enemies: e.next,
      alliesId: idsOf(a.next, idx),
      enemiesId: idsOf(e.next, idx),
      updatedAt: t,
    }
    await db.factions.put(after as never)
    await recordHistory('factions', f as unknown as Record<string, unknown>, after as unknown as Record<string, unknown>, `随「${from}→${to}」改名同步`)
    out.factions++
    out.relations += replaced
  }

  const chars = (await db.characters.where('projectId').equals(projectId).toArray()) as unknown as CharacterLite[]
  for (const c of chars) {
    if (c.id == null || norm(c.faction) !== from) continue
    const after = { ...c, faction: to, factionId: idx.get(to), updatedAt: t }
    await db.characters.put(after as never)
    await recordHistory(
      'characters',
      c as unknown as Record<string, unknown>,
      after as unknown as Record<string, unknown>,
      `随势力「${from}→${to}」改名同步`,
    )
    out.characters++
  }

  return out
}
