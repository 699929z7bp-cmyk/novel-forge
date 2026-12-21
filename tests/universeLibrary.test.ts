import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db, now } from '../src/db/db'
import { copyEntries, libraryOf, seriesBooks } from '../src/lib/universeLibrary'
import { makeProject } from './support'

/**
 * U-5：跨书带入设定。
 *
 * 钉死四件事：
 *   1. 只认同系列（同一个 universeId）的书，别的书看不见
 *   2. 同名的条目在来源书里标「已有」，不勾、不复制
 *   3. 复制过来的是新行（新 id、新 gid、projectId 指向这本书），势力关系的 id 锚被清掉
 *   4. 可撤销：撤了之后一条不剩
 */

const term = (pid: number, name: string, over: Record<string, unknown> = {}) => ({
  projectId: pid, name, aliases: [], kind: '组织', definition: '定义', note: '', revealVolume: 1,
  createdAt: now(), updatedAt: now(), ...over,
})

const fac = (pid: number, name: string, over: Record<string, unknown> = {}) => ({
  projectId: pid, name, type: '门派', ideology: '', stance: '', allies: [], enemies: [],
  alliesId: [99], enemiesId: [99], note: '', revealVolume: 1, order: 1,
  createdAt: now(), updatedAt: now(), ...over,
})

const clean = async (pids: number[]) => {
  for (const pid of pids) {
    for (const t of ['terms', 'factions', 'goldenFingers', 'worldDims'] as const) {
      const s = (db as unknown as Record<string, { where: (k: string) => { equals: (v: number) => { delete: () => Promise<unknown> } } }>)[t]
      await s.where('projectId').equals(pid).delete()
    }
    await db.projects.delete(pid)
  }
}

const twoBooks = async (sameUniverse = true) => {
  const pidA = (await db.projects.add(makeProject({ title: '第一部', universeId: 7 }))) as number
  const pidB = (await db.projects.add(makeProject({ title: '第二部', universeId: sameUniverse ? 7 : 8 }))) as number
  return { pidA, pidB }
}

test('U-5 只认同系列：不同宇宙的书看不见', async () => {
  const { pidA, pidB } = await twoBooks(false)
  assert.deepEqual(await seriesBooks(pidA), [])
  void pidB
  await clean([pidA, pidB])
})

test('U-5 不带系列时没有任何来源', async () => {
  const pid = (await db.projects.add(makeProject({ title: '单本' }))) as number
  assert.deepEqual(await seriesBooks(pid), [])
  await clean([pid])
})

test('U-5 同系列能看到对方；同名条目标「已有」', async () => {
  const { pidA, pidB } = await twoBooks()
  await db.terms.add(term(pidA, '青云宗') as never)
  await db.terms.add(term(pidA, '血刀门') as never)
  await db.terms.add(term(pidB, '青云宗') as never)

  const src = await seriesBooks(pidA)
  assert.equal(src.length, 1)
  assert.equal(src[0].project.id, pidB)

  const lib = await libraryOf(pidA, pidB)
  const qy = lib.find((e) => e.name === '青云宗')
  assert.equal(qy?.exists, true, '这本书已经有「青云宗」')
  await clean([pidA, pidB])
})

test('U-5 带入：新行（新 id / 新 gid / 指向这本书），势力关系的锚被清掉', async () => {
  const { pidA, pidB } = await twoBooks()
  const tId = (await db.terms.add(term(pidB, '血刀门') as never)) as number
  const fId = (await db.factions.add(fac(pidB, '天音阁') as never)) as number

  const res = await copyEntries(pidA, [
    { table: 'terms', id: tId },
    { table: 'factions', id: fId },
  ])
  assert.equal(res.added, 2)
  assert.equal(res.skipped, 0)

  const mine = await db.terms.where('projectId').equals(pidA).toArray()
  assert.equal(mine.length, 1)
  assert.equal(mine[0].name, '血刀门')
  assert.notEqual(mine[0].id, tId, '是新的一行')
  assert.ok(mine[0].gid && mine[0].gid !== (await db.terms.get(tId))?.gid, 'gid 重新生成')

  const f = await db.factions.where('projectId').equals(pidA).first()
  assert.equal(f?.alliesId, undefined, '源书那边的锚不能带过来')
  assert.equal(f?.enemiesId, undefined)

  const n = await res.undo()
  assert.equal(n, 2)
  assert.equal(await db.terms.where('projectId').equals(pidA).count(), 0)
  await clean([pidA, pidB])
})

test('U-5 带入：同名跳过，不会复制出两条', async () => {
  const { pidA, pidB } = await twoBooks()
  const tId = (await db.terms.add(term(pidB, '青云宗') as never)) as number
  await db.terms.add(term(pidA, '青云宗') as never)

  const res = await copyEntries(pidA, [{ table: 'terms', id: tId }])
  assert.equal(res.added, 0)
  assert.equal(res.skipped, 1)
  assert.equal(await db.terms.where('projectId').equals(pidA).count(), 1, '还是一行')
  await clean([pidA, pidB])
})
