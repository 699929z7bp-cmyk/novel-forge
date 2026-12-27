import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db } from '../src/db/db'
import { describeEntry, directionImpact, lockDirection, saveDirection, unlockDirection } from '../src/lib/directionSave'
import { makeChapter, makeProject, makeVolume } from './support'
import type { DirectionProfile } from '../src/db/types'

async function seed() {
  const projectId = (await db.projects.add(makeProject({ title: '方向锁测试' }))) as number
  const base: DirectionProfile = {
    projectId,
    pov: '第一人称',
    structure: '单线推进',
    tone: '悬疑压迫',
    style: '白描快节奏',
    mainPleasure: '解谜',
    mainHook: '危机悬置',
    likeWhat: '',
    different: '',
    oneLine: '一句定位',
    discipline: ['不写长说明段'],
    note: '',
    updatedAt: Date.now(),
  }
  await db.direction.put(base)
  return projectId
}

test('老历史条目缺 before/after 也不炸（P0-3）', () => {
  // 早期云端行只有 changed：读页面时不能因为读不到 before/after 把整页带崩
  const legacy = { at: 1, by: '本机', changed: ['视角'] } as unknown as Parameters<typeof describeEntry>[0]
  assert.deepEqual(describeEntry(legacy), ['视角：空 → 空'])
  const noChanged = { at: 2, by: '本机', changed: undefined } as unknown as Parameters<typeof describeEntry>[0]
  assert.deepEqual(describeEntry(noChanged), [])
})

test('保存一条改动：版本 +1，历史记 before/after，by 可读', async () => {
  const id = await seed()
  const r = await saveDirection(id, { pov: '第三人称限知' }, '审查员')
  assert.deepEqual(r.changed, ['pov'])
  assert.equal(r.version, 1)
  const row = await db.direction.get(id)
  assert.equal(row?.version, 1)
  assert.equal(row?.history?.[0].by, '审查员')
  assert.deepEqual(row?.history?.[0].changed, ['视角'])
  assert.equal(row?.history?.[0].before.pov, '第一人称')
  assert.equal(row?.history?.[0].after.pov, '第三人称限知')
})

test('只写 patch：另一端的旧对象不会把别的字段冲掉', async () => {
  const id = await seed()
  await saveDirection(id, { pov: '第三人称限知' }, 'A')
  await saveDirection(id, { tone: '轻松沙雕' }, 'B')
  const row = await db.direction.get(id)
  assert.equal(row?.pov, '第三人称限知')
  assert.equal(row?.tone, '轻松沙雕')
  assert.equal(row?.version, 2)
})

test('锁定后拒绝改；解锁后放行', async () => {
  const id = await seed()
  await lockDirection(id, '审查员')
  await assert.rejects(() => saveDirection(id, { structure: '双线并行' }), /已锁定/)
  const locked = await db.direction.get(id)
  assert.equal(locked?.lockedBy, '审查员')
  assert.ok(locked?.lockedAt)
  await unlockDirection(id)
  const r = await saveDirection(id, { structure: '双线并行' })
  assert.deepEqual(r.changed, ['structure'])
})

test('同值不算改动：不涨版本、不写历史', async () => {
  const id = await seed()
  const r = await saveDirection(id, { pov: '第一人称' })
  assert.deepEqual(r.changed, [])
  const row = await db.direction.get(id)
  assert.equal(row?.version, undefined)
  assert.equal(row?.history, undefined)
})

test('影响面：细纲 / 正文 / 卷分别计数，正文只算有内容的', async () => {
  const id = await seed()
  await db.volumes.add(makeVolume(id, { index: 1, title: '第一卷' }))
  await db.chapters.add(makeChapter(id, { index: 1, content: '写了' }))
  await db.chapters.add(makeChapter(id, { index: 2, content: '   ' }))
  const impact = await directionImpact(id)
  assert.equal(impact.volumes, 1)
  assert.equal(impact.chapters, 2)
  assert.equal(impact.manuscript, 1)
  assert.equal(impact.settings, 0)
})

test('历史只留最近 20 条', async () => {
  const id = await seed()
  for (let i = 0; i < 22; i++) await saveDirection(id, { note: `第 ${i} 次` }, '压测')
  const row = await db.direction.get(id)
  assert.equal(row?.history?.length, 20)
  assert.equal(row?.version, 22)
  assert.equal(row?.history?.[19].after.note, '第 21 次')
})
