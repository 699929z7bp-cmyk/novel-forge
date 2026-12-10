import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { HIDEABLE_CARDS, isHidden, orderedKeys, reorderKeys, toggleHidden } from '../src/lib/overviewPref'

test('toggleHidden：未隐藏时追加，已隐藏时移除，且不改原数组', () => {
  const before: string[] = []
  const added = toggleHidden(before, 'milestones')
  assert.deepEqual(added, ['milestones'])
  assert.deepEqual(before, [])

  const removed = toggleHidden(added, 'milestones')
  assert.deepEqual(removed, [])
})

test('isHidden：按 key 命中判断', () => {
  assert.equal(isHidden(['ai'], 'ai'), true)
  assert.equal(isHidden(['ai'], 'characters'), false)
})

test('可隐藏卡片 key 唯一，避免渲染时按 key 串台', () => {
  const keys = HIDEABLE_CARDS.map((c) => c.key)
  assert.equal(new Set(keys).size, keys.length)
})

test('orderedKeys：偏好顺序在前，其余按注册表默认追加，游离 key 忽略', () => {
  const registry = [
    { key: 'a', title: 'A' },
    { key: 'b', title: 'B' },
    { key: 'c', title: 'C' },
  ]
  assert.deepEqual(orderedKeys(registry, ['c', 'a']), ['c', 'a', 'b'])
  assert.deepEqual(orderedKeys(registry, []), ['a', 'b', 'c'])
  assert.deepEqual(orderedKeys(registry, ['ghost', 'b']), ['b', 'a', 'c'])
})

test('reorderKeys：把拖动项移到目标项之前，不改原数组', () => {
  const order = ['a', 'b', 'c']
  const next = reorderKeys(order, 'a', 'c')
  assert.deepEqual(next, ['b', 'a', 'c'])
  assert.deepEqual(order, ['a', 'b', 'c'])

  assert.deepEqual(reorderKeys(order, 'a', 'a'), order)
  // 目标不在数组里：追加到末尾
  assert.deepEqual(reorderKeys(order, 'b', 'ghost'), ['a', 'c', 'b'])
})
