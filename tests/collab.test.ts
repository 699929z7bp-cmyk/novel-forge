import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { collabSummary } from '../src/lib/collab'

test('汇总协作者：计数、在线数、是否有冲突', () => {
  const s = collabSummary([
    { id: 'a', name: '阿澄', online: true },
    { id: 'b', name: '北屿', online: false, conflict: true },
  ])
  assert.equal(s.count, 2)
  assert.equal(s.onlineCount, 1)
  assert.equal(s.hasConflict, true)
  assert.equal(s.shown.length, 2)
})

test('协作者超出头像上限时截断，剩余数由组件用 +N 展示', () => {
  const s = collabSummary(
    [
      { id: 'a', name: '阿澄', online: true },
      { id: 'b', name: '北屿' },
      { id: 'c', name: '岑一' },
      { id: 'd', name: '待琢' },
    ],
    3,
  )
  assert.equal(s.count, 4)
  assert.equal(s.shown.length, 3)
  assert.equal(s.count - s.shown.length, 1)
})

test('空协作者列表：无在线、无冲突、不展示头像', () => {
  const s = collabSummary([])
  assert.equal(s.count, 0)
  assert.equal(s.onlineCount, 0)
  assert.equal(s.hasConflict, false)
  assert.deepEqual(s.shown, [])
})
