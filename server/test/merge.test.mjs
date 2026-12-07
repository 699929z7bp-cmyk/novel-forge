import test from 'node:test'
import assert from 'node:assert/strict'
import { mergePayload, mergeTombs, tombBlocks, sectionTimes } from '../src/merge.ts'

test('① 两边都打点：远端时间新，远端赢', () => {
  const r = mergePayload({ a: 1, __at: { a: 100 } }, { a: 2, __at: { a: 200 } }, 100, 200)
  assert.equal(r.payload.a, 2)
  assert.deepEqual(r.sections, ['a'])
})

test('② 两边都打点：本地时间新，本地不被顶', () => {
  const r = mergePayload({ a: 1, __at: { a: 300 } }, { a: 2, __at: { a: 200 } }, 300, 200)
  assert.equal(r.payload.a, 1)
  assert.deepEqual(r.sections, [])
})

test('③ 时间相等：保本地（先到的不被后到的同刻值顶掉）', () => {
  const r = mergePayload({ a: 'local', __at: { a: 500 } }, { a: 'remote', __at: { a: 500 } }, 500, 500)
  assert.equal(r.payload.a, 'local')
})

test('④ 只有远端打点：远端赢（本地那份是照抄的旧值）', () => {
  const r = mergePayload({ a: 'old' }, { a: 'edited', __at: { a: 900 } }, 900, 1000)
  assert.equal(r.payload.a, 'edited')
})

test('⑤ 只有本地打点：本地赢（远端不许用无点旧值覆盖）', () => {
  const r = mergePayload({ a: 'mine', __at: { a: 900 } }, { a: 'old' }, 900, 1000)
  assert.equal(r.payload.a, 'mine')
})

test('⑥ 都没打点：退回整行时间兜底', () => {
  assert.equal(mergePayload({ a: 1 }, { a: 2 }, 100, 200).payload.a, 2)
  assert.equal(mergePayload({ a: 1 }, { a: 2 }, 300, 200).payload.a, 1)
})

test('⑦ 核心场景：两台设备分别改不同块，两块都留下', () => {
  const local = { title: '第2章 改名', goal: '原细纲', __at: { title: 1000, goal: 1000 } }
  const remote = { title: '第2章', goal: 'B 补的转折', __at: { title: 1000, goal: 2000 } }
  const r = mergePayload(local, remote, 1000, 2000)
  assert.equal(r.payload.title, '第2章 改名')
  assert.equal(r.payload.goal, 'B 补的转折')
  assert.deepEqual(r.sections, ['goal'])
  assert.deepEqual(r.payload.__at, { title: 1000, goal: 2000 })
})

test('⑧ 坏 JSON：保留本地，并回报错误（绝不清空）', () => {
  const r = mergePayload({ a: 1 }, '{坏掉的 json', 100, 200)
  assert.equal(r.payload.a, 1)
  assert.equal(r.error, 'remote-bad-json')
  assert.equal(mergePayload('{也坏', { a: 1 }, 100, 200).payload.a, undefined)
})

test('⑨ 单边新增的 key 会被收进来', () => {
  const r = mergePayload({ a: 1, __at: { a: 100 } }, { b: 2, __at: { b: 150 } }, 100, 150)
  assert.equal(r.payload.a, 1)
  assert.equal(r.payload.b, 2)
})

test('⑩ __at 取两边最大值，不被更旧的写入回退', () => {
  const r = mergePayload({ a: 1, __at: { a: 800 } }, { a: 2, __at: { a: 700 } }, 800, 700)
  assert.deepEqual(r.payload.__at, { a: 800 })
})

test('⑪ sectionTimes 对脏数据宽容', () => {
  assert.deepEqual(sectionTimes({ __at: { a: '120', b: 0, c: 'x' } }), { a: 120 })
  assert.deepEqual(sectionTimes({ __at: 'not-obj' }), {})
  assert.deepEqual(sectionTimes({}), {})
})

test('⑫ 墓碑合并：同键取新，异键并集', () => {
  const m = mergeTombs(
    [{ tbl: 'chapters', gid: 'c1', at: 100 }, { tbl: 'chapters', gid: 'c2', at: 100 }],
    [{ tbl: 'chapters', gid: 'c1', at: 200 }, { tbl: 'volumes', gid: 'v1', at: 50 }],
  )
  assert.equal(m.length, 3)
  assert.equal(m.find((t) => t.gid === 'c1').at, 200)
})

test('⑬ 墓碑拦截：删得不早于该行时间 → 不许复活', () => {
  const tombs = [{ tbl: 'chapters', gid: 'c1', at: 500 }]
  assert.equal(tombBlocks(tombs, 'chapters', 'c1', 400), true)
  assert.equal(tombBlocks(tombs, 'chapters', 'c1', 500), true)
  assert.equal(tombBlocks(tombs, 'chapters', 'c1', 600), false)
  assert.equal(tombBlocks(tombs, 'chapters', 'c2', 100), false)
})

test('⑭ 只有簿记字段不同（updatedAt/projectId）不算被顶掉的一块', () => {
  const r = mergePayload(
    { a: 1, topicLine: 'A', updatedAt: 100, projectId: 1, __at: { a: 100, topicLine: 100 } },
    { a: 1, topicLine: 'B', updatedAt: 900, projectId: 1, __at: { a: 100, topicLine: 900 } },
    100,
    900,
  )
  assert.equal(r.payload.topicLine, 'B')
  assert.deepEqual(r.sections, ['topicLine'])
})
