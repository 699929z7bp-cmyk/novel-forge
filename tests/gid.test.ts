import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import Dexie from 'dexie'
import { newGid, withGids } from '../src/db/gid'
import { db } from '../src/db/db'
import { makeChapter, makeProject } from './support'

const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

test('withGids：已有 gid 原样保留（重跑不换身份）', () => {
  const rows = [{ gid: 'keep-me', v: 1 }, { v: 2 }]
  const r = withGids(rows, () => 'fresh')
  assert.equal(r.rows[0].gid, 'keep-me')
  assert.equal(r.rows[1].gid, 'fresh')
  assert.equal(r.assigned, 1)
  assert.equal(r.deduped, 0)
})

test('withGids：撞车的重打，不整批写失败', () => {
  const r = withGids([{ gid: 'dup' }, { gid: 'dup' }], () => 'x' + Math.random())
  assert.notEqual(r.rows[0].gid, r.rows[1].gid)
  assert.equal(r.deduped, 1)
})

test('withGids：空白 gid 当没有', () => {
  const r = withGids([{ gid: '   ' }], () => 'filled')
  assert.equal(r.rows[0].gid, 'filled')
})

test('newGid 是合法 uuid v4', () => {
  for (let i = 0; i < 50; i++) assert.match(newGid(), uuidRe)
})

test('v10 迁移：v9 老库升上来，每行补 gid、唯一，且重开不换身份', async () => {
  await Dexie.delete('novel-forge')
  // 造一个 v9 老库：只有两张表，行里都没有 gid
  const legacy = new Dexie('novel-forge')
  legacy.version(9).stores({
    projects: '++id, title, updatedAt',
    chapters: '++id, projectId, index',
  })
  await legacy.open()
  await legacy.table('projects').add(makeProject() as unknown as Record<string, unknown>)
  const chapters = Array.from({ length: 40 }, (_, i) => makeChapter(1, { index: i + 1 }))
  await legacy.table('chapters').bulkAdd(chapters as unknown as Record<string, unknown>[])
  legacy.close()

  await db.open()
  const rows = await db.chapters.toArray()
  assert.equal(rows.length, 40, '行数不许变')
  const gids = rows.map((r) => r.gid)
  assert.ok(gids.every((g) => typeof g === 'string' && uuidRe.test(g)), '每行都有合法 gid')
  assert.equal(new Set(gids).size, 40, 'gid 必须互不相同')
  const proj = await db.projects.toArray()
  assert.equal(proj.length, 1)
  assert.ok(proj[0].gid && uuidRe.test(proj[0].gid))
  // 新表真的建出来了
  const names = db.tables.map((t) => t.name)
  assert.ok(names.includes('outbox') && names.includes('syncMeta'), names.join(','))

  // 重开一次：不许换身份
  db.close()
  await db.open()
  const again = (await db.chapters.toArray()).map((r) => r.gid)
  assert.deepEqual(again.sort(), gids.slice().sort(), 'gid 必须稳定')

  // creating 钩子：新写入的行自动带 gid
  const id = await db.chapters.add(makeChapter(1, { index: 99 }))
  const one = await db.chapters.get(id)
  assert.ok(one?.gid && uuidRe.test(one.gid), String(one?.gid))

  // &gid 唯一索引确实生效：硬塞重复 gid 必须被拒
  const dup = makeChapter(1, { index: 100 }) as Record<string, unknown>
  dup.gid = one!.gid
  await assert.rejects(() => db.chapters.add(dup as never), /Constraint|constraint|uniqueness|Key/)
})
