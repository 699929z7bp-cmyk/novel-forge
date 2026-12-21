/**
 * U-1：势力关系的 id 锚。
 *
 * 三条要钉死的：
 *   1. 迁移按名字补 id，认不出的名字不删（交给自检报）
 *   2. 迁移幂等：第二遍什么都不改，不产生历史噪音
 *   3. 改名级联：别人的盟友/敌对、人物的阵营跟着改，id 不变，历史留一版
 */
import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db, now } from '../src/db/db'
import { cascadeFactionRename, migrateFactionRelationIds, syncFactionIds } from '../src/lib/factionRelations'
import { historyOf } from '../src/lib/settingHistory'
import { makeProject } from './support'

const fac = (pid: number, name: string, over: Record<string, unknown> = {}) => ({
  projectId: pid,
  name,
  type: '门派',
  ideology: '',
  stance: '',
  allies: [] as string[],
  enemies: [] as string[],
  note: '',
  revealVolume: null,
  order: 1,
  createdAt: now(),
  updatedAt: now(),
  ...over,
})

const chr = (pid: number, name: string, faction: string) => ({
  projectId: pid,
  name,
  aliases: [],
  role: '主角',
  want: '',
  obstacle: '',
  relationCurve: '',
  firstChapter: null,
  faction,
  createdAt: now(),
  updatedAt: now(),
})

async function seed() {
  const pid = (await db.projects.add(makeProject())) as number
  const a = (await db.factions.add(fac(pid, '青云宗', { allies: ['血刀门', '不存在宗'], order: 1 }))) as number
  const b = (await db.factions.add(fac(pid, '血刀门', { allies: ['青云宗'], order: 2 }))) as number
  const c = (await db.characters.add(chr(pid, '林七', '青云宗'))) as number
  return { pid, a, b, c }
}

async function clean(pid: number) {
  await db.settingHistory.where('projectId').equals(pid).delete()
  await db.factions.where('projectId').equals(pid).delete()
  await db.characters.where('projectId').equals(pid).delete()
  await db.projects.delete(pid)
}

test('U-1 迁移：名字补成 id，认不出的名字不删', async () => {
  const { pid, a, b, c } = await seed()
  const n = await migrateFactionRelationIds(pid)
  assert.equal(n, 3, '两条势力 + 一个人物')

  const fa = await db.factions.get(a)
  assert.deepEqual(fa?.alliesId, [b], '血刀门解析到了 id')
  assert.deepEqual(fa?.allies, ['血刀门', '不存在宗'], '认不出的名字留着，交给自检')
  assert.equal(fa?.alliesId?.length, 1, '认不出的名字不产生 id')

  const fb = await db.factions.get(b)
  assert.deepEqual(fb?.alliesId, [a])

  const ch = await db.characters.get(c)
  assert.equal(ch?.factionId, a)
  assert.equal(ch?.faction, '青云宗', '名字不动')

  await clean(pid)
})

test('U-1 迁移：第二遍不改任何行（幂等），也不写历史', async () => {
  const { pid } = await seed()
  await migrateFactionRelationIds(pid)
  const again = await migrateFactionRelationIds(pid)
  assert.equal(again, 0)
  assert.equal((await db.settingHistory.where('projectId').equals(pid).count()), 0, '迁移不产生历史噪音')
  await clean(pid)
})

test('U-1 改名级联：别人的盟友 / 人物阵营跟着改，id 不变，历史留一版', async () => {
  const { pid, a, b, c } = await seed()
  await migrateFactionRelationIds(pid)

  // 把「青云宗」改名成「青云剑宗」（SettingWorkbench 里先 update 再调级联）
  await db.factions.update(a, { name: '青云剑宗', updatedAt: now() })
  const hit = await cascadeFactionRename(pid, '青云宗', '青云剑宗')
  assert.deepEqual(hit, { factions: 1, characters: 1, relations: 1 })

  const fb = await db.factions.get(b)
  assert.deepEqual(fb?.allies, ['青云剑宗'], '盟友里的旧名被换掉')
  assert.deepEqual(fb?.alliesId, [a], 'id 仍然指向同一条势力')

  const ch = await db.characters.get(c)
  assert.equal(ch?.faction, '青云剑宗')
  assert.equal(ch?.factionId, a)

  const hist = await historyOf('factions', b)
  assert.equal(hist.length, 1, '级联改别人也要留历史（能回滚）')
  assert.equal(hist[0].action, '随「青云宗→青云剑宗」改名同步')

  await clean(pid)
})

test('U-1 改名级联：旧名和新名同时写在盟友里，去重成一条', async () => {
  const pid = (await db.projects.add(makeProject())) as number
  const a = (await db.factions.add(fac(pid, '甲宗', { order: 1 }))) as number
  const b = (await db.factions.add(fac(pid, '乙宗', { allies: ['甲宗', '甲宗盟'], order: 2 }))) as number

  await db.factions.update(a, { name: '甲宗盟' })
  const hit = await cascadeFactionRename(pid, '甲宗', '甲宗盟')
  assert.equal(hit.relations, 1)

  const fb = await db.factions.get(b)
  assert.deepEqual(fb?.allies, ['甲宗盟'], '不该留下两条重复的盟友')
  await clean(pid)
})

test('U-1 改名级联：空名 / 同名直接返回，不动库', async () => {
  const pid = (await db.projects.add(makeProject())) as number
  const a = (await db.factions.add(fac(pid, '甲宗', { allies: ['甲宗'] }))) as number
  assert.deepEqual(await cascadeFactionRename(pid, '', '乙'), { factions: 0, characters: 0, relations: 0 })
  assert.deepEqual(await cascadeFactionRename(pid, '甲宗', '甲宗'), { factions: 0, characters: 0, relations: 0 })
  assert.deepEqual((await db.factions.get(a))?.allies, ['甲宗'])
  await clean(pid)
})

test('U-1 单行对齐：作者加了盟友，id 锚当场跟上（不等下次进页面）', async () => {
  const { pid, a, b } = await seed()
  await migrateFactionRelationIds(pid)
  assert.deepEqual((await db.factions.get(a))?.alliesId, [b])

  // 在面板里删掉一个、再加一个（名字改了但锚还是上一版）
  await db.factions.update(a, { allies: [] as string[], updatedAt: now() })
  await syncFactionIds(a)
  assert.deepEqual((await db.factions.get(a))?.alliesId, [], '删掉的名字不能留着锚')

  await db.factions.update(a, { allies: ['血刀门'] as string[], updatedAt: now() })
  await syncFactionIds(a)
  assert.deepEqual((await db.factions.get(a))?.alliesId, [b], '加回来的名字要重新锚上')

  // 第二遍不改库（幂等），也不写历史
  const before = await db.factions.get(a)
  await syncFactionIds(a)
  assert.equal((await db.factions.get(a))?.updatedAt, before?.updatedAt)
  assert.equal((await db.settingHistory.where('projectId').equals(pid).count()), 0)

  await clean(pid)
})
