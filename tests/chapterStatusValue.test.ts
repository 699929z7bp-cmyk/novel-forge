import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { isDone, isStarted, isPending, normalizeStatus, statusLabel, cycleStatus, STATUS_OPTIONS } from '../src/lib/chapterStatusValue'

test('五态齐备，标签可辨', () => {
  assert.deepEqual(STATUS_OPTIONS.map((o) => o.value), ['planning', 'draft', 'writing', 'done', 'published'])
  assert.equal(statusLabel('planning'), '规划')
  assert.equal(statusLabel('draft'), '待写')
  assert.equal(statusLabel('todo'), '待写')
  assert.equal(statusLabel('writing'), '写作中')
  assert.equal(statusLabel('done'), '已定稿')
  assert.equal(statusLabel('published'), '已发布')
})

test('isDone：定稿与发布都算完成，其余不算', () => {
  assert.equal(isDone('done'), true)
  assert.equal(isDone('published'), true)
  for (const s of ['planning', 'draft', 'todo', 'writing'] as const) assert.equal(isDone(s), false)
  assert.equal(isDone(undefined), false)
})

test('isStarted / isPending：写作中与完成态算动过笔', () => {
  assert.equal(isStarted('writing'), true)
  assert.equal(isStarted('done'), true)
  assert.equal(isStarted('published'), true)
  assert.equal(isStarted('draft'), false)
  assert.equal(isPending('draft'), true)
  assert.equal(isPending('planning'), true)
  assert.equal(isPending('writing'), false)
})

test('normalizeStatus：合法值原样，旧值与脏值兜底', () => {
  for (const s of ['planning', 'draft', 'todo', 'writing', 'done', 'published']) {
    assert.equal(normalizeStatus(s), s)
  }
  assert.equal(normalizeStatus('done'), 'done') // 旧 done 值保真
  assert.equal(normalizeStatus('draft'), 'draft') // 旧 draft 值保真（向后兼容）
  assert.equal(normalizeStatus('DONE'), 'draft')
  assert.equal(normalizeStatus(null), 'draft')
  assert.equal(normalizeStatus(42), 'draft')
})

test('cycleStatus：二态快捷切换兼容旧行为', () => {
  assert.equal(cycleStatus('done'), 'draft')
  assert.equal(cycleStatus('published'), 'draft')
  assert.equal(cycleStatus('draft'), 'done')
  assert.equal(cycleStatus('writing'), 'done')
})
