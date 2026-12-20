import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { AUTO_SNAP_KEEP, SNAPSHOT_KEEP, bucketOf, groupSnaps, planPrune } from '../src/lib/snapshots'
import { AUTO_SNAP_GAP, shouldAutoSnap } from '../src/lib/autoSnap'
import type { SnapshotRow } from '../src/db/types'

const DAY = 24 * 3600 * 1000
const NOW = new Date('2026-12-20T12:00:00+08:00').getTime()

let sid = 0
const mk = (at: number, reason: string): SnapshotRow => ({
  id: ++sid,
  projectId: 1,
  chapterId: 1,
  index: 1,
  words: 100,
  content: `第 ${sid} 版`,
  at,
  reason,
})

test('快照分桶：三种 reason 各进各的桶', () => {
  assert.equal(bucketOf('手动保存前'), 'manual')
  assert.equal(bucketOf('自动存档'), 'auto')
  assert.equal(bucketOf('删掉一大段前'), 'auto')
  assert.equal(bucketOf('批量替换前'), 'danger')
  assert.equal(bucketOf('AI 改写前'), 'danger')
  assert.equal(bucketOf('恢复前'), 'danger')
  assert.equal(bucketOf('冲突覆盖前留底'), 'danger')
  // 没见过的 reason 默认按手动算：宁可多留，不能悄悄删掉
  assert.equal(bucketOf('某个新加的时机'), 'manual')
})

test('淘汰：手动只留最新 20 条', () => {
  const rows = Array.from({ length: 25 }, (_, i) => mk(NOW - i * 1000, '手动保存前'))
  const del = planPrune(rows, NOW)
  assert.equal(del.length, 25 - SNAPSHOT_KEEP)
  // 删的是最老的 5 条
  assert.deepEqual(del.sort((a, b) => a - b), rows.slice(20).map((r) => r.id!).sort((a, b) => a - b))
})

test('淘汰：自动只留最新 12 条', () => {
  const rows = Array.from({ length: 20 }, (_, i) => mk(NOW - i * 1000, '自动存档'))
  const del = planPrune(rows, NOW)
  assert.equal(del.length, 20 - AUTO_SNAP_KEEP)
})

test('淘汰：连按 30 次 Ctrl+S 也挤不掉三天前的「批量替换前」', () => {
  const danger = mk(NOW - 3 * DAY, '批量替换前')
  const manual = Array.from({ length: 30 }, (_, i) => mk(NOW - i * 1000, '手动保存前'))
  const del = planPrune([danger, ...manual], NOW)
  assert.equal(del.includes(danger.id!), false)
})

test('淘汰：危险快照 7 天内一条不删', () => {
  // 0…6 天前：都还在「一周内」，一条都不许动
  const rows = Array.from({ length: 7 }, (_, i) => mk(NOW - i * DAY, '批量替换前'))
  assert.deepEqual(planPrune(rows, NOW), [])
})

test('淘汰：危险快照超过一周后每个自然周只留最新一条', () => {
  // 同一天（周三）三条 + 隔一周一条
  const base = new Date('2026-11-04T10:00:00+08:00').getTime() // 周三
  const rows = [
    mk(base, '批量替换前'),
    mk(base - 3600_000, '批量替换前'),
    mk(base - 7200_000, '批量替换前'),
    mk(base - 8 * DAY, '批量替换前'),
  ]
  const del = planPrune(rows, NOW)
  assert.equal(del.length, 2) // 同周两条被折叠
  assert.equal(del.includes(rows[0].id!), false) // 每周最新那条留着
  assert.equal(del.includes(rows[3].id!), false) // 上一周的最新的也留着
})

test('分组：今天 / 昨天 / 更早，空的组不出现', () => {
  const rows = [mk(NOW - 3600_000, '手动保存前'), mk(NOW - DAY - 3600_000, '自动存档'), mk(NOW - 10 * DAY, '恢复前')]
  const g = groupSnaps(rows, NOW)
  assert.deepEqual(g.map((x) => x.label), ['今天', '昨天', '更早'])
  assert.deepEqual(g.map((x) => x.rows.length), [1, 1, 1])
  assert.deepEqual(groupSnaps([mk(NOW, '手动保存前')], NOW).map((x) => x.label), ['今天'])
  assert.deepEqual(groupSnaps([], NOW), [])
})

test('自动存档判定：刚打开一章不该立刻留一版', () => {
  assert.equal(shouldAutoSnap(NOW, NOW, AUTO_SNAP_GAP), false)
  assert.equal(shouldAutoSnap(NOW, 0), false)
  assert.equal(shouldAutoSnap(NOW, NOW - 1000, AUTO_SNAP_GAP), false)
})

test('自动存档判定：满 10 分钟才动手', () => {
  assert.equal(shouldAutoSnap(NOW, NOW - AUTO_SNAP_GAP, AUTO_SNAP_GAP), true)
  assert.equal(shouldAutoSnap(NOW, NOW - AUTO_SNAP_GAP + 1, AUTO_SNAP_GAP), false)
})

test('自动存档判定：间隔可被偏好覆盖，但不能小到无意义', () => {
  assert.equal(shouldAutoSnap(NOW, NOW - 2000, 1500), true)
  assert.equal(shouldAutoSnap(NOW, NOW - 500, 1), false) // 被夹到 1000ms
})
