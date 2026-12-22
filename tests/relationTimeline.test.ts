import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildTimeline } from '../src/lib/relationTimeline'
import type { CharacterRow, RelationRow } from '../src/db/types'

/**
 * 关系演进（B11 / C-P2-5）。
 * 只按 sinceChapter 归档：不猜、不补，没标章的单独一桶。
 */

const person = (id: number, name: string): CharacterRow =>
  ({ id, projectId: 1, name, role: '助力者', aliases: [], createdAt: id, updatedAt: id }) as CharacterRow

const rel = (id: number, fromId: number, toId: number, type: string, sinceChapter: number | null): RelationRow =>
  ({ id, projectId: 1, fromId, toId, type, sinceChapter, note: '', createdAt: id, updatedAt: id }) as RelationRow

const cast = [person(1, '周岚'), person(2, '顾长风'), person(3, '沈砚')]

test('按章分桶：章号升序，未标章排最后', () => {
  const t = buildTimeline(cast, [
    rel(1, 1, 2, '对立', 3),
    rel(2, 1, 3, '师徒', 1),
    rel(3, 2, 3, '盟友', null),
  ])
  assert.deepEqual(
    t.buckets.map((b) => b.chapter),
    [1, 3, null],
  )
  assert.equal(t.marked, 2)
  assert.equal(t.unmarked, 1)
  assert.equal(t.maxChapter, 3)
})

test('同一对人可以在多章各有一条：先盟友后对立，都留着', () => {
  const t = buildTimeline(cast, [rel(1, 1, 2, '盟友', 1), rel(2, 1, 2, '对立', 5)])
  assert.equal(t.buckets.length, 2)
  assert.equal(t.buckets[0].items[0].type, '盟友')
  assert.equal(t.buckets[1].items[0].type, '对立')
})

test('章号超出这本书现有章数：照归档，但打「计划中」标记', () => {
  const t = buildTimeline(cast, [rel(1, 1, 2, '对立', 9), rel(2, 1, 3, '师徒', 2)], 3)
  const b9 = t.buckets.find((b) => b.chapter === 9)
  assert.ok(b9)
  assert.equal(b9.planned, true)
  assert.equal(t.buckets.find((b) => b.chapter === 2)?.planned, false)
})

test('柱子高度取「最挤那章」，不因为一条关系就拉满', () => {
  const t = buildTimeline(cast, [rel(1, 1, 2, '对立', 1), rel(2, 1, 3, '师徒', 2), rel(3, 2, 3, '盟友', 2)])
  assert.equal(t.busiest, 2)
  assert.equal(t.counts.get(2), 2)
  assert.equal(t.counts.get(1), 1)
})

test('人物被删了：名字兜底写「（已删除）」，不抛错', () => {
  const t = buildTimeline(cast, [rel(1, 1, 99, '对立', 1)])
  assert.equal(t.buckets[0].items[0].toName, '（已删除）')
})

test('一条关系都没有：空桶，maxChapter 0，busiest 至少 1（画图不除零）', () => {
  const t = buildTimeline(cast, [])
  assert.equal(t.buckets.length, 0)
  assert.equal(t.maxChapter, 0)
  assert.equal(t.busiest, 1)
})
