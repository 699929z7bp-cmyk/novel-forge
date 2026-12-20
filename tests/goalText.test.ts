import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { goalReading } from '../src/lib/goalText'

test('目标进度：没设目标就不显示任何数字', () => {
  assert.deepEqual(goalReading(2600, 0), { rawPct: 0, barPct: 0, over: false, label: '' })
  assert.equal(goalReading(2600, null).label, '')
  assert.equal(goalReading(2600, undefined).label, '')
})

test('目标进度：正常区间按整数百分比', () => {
  assert.equal(goalReading(1234, 2500).label, '49%')
  assert.equal(goalReading(0, 2500).label, '0%')
  assert.equal(goalReading(2000, 2000).label, '100%')
})

test('目标进度：差一个字不能提前报 100%', () => {
  // 1999/2000 = 99.95%，四舍五入会变成 100% —— 作者会以为已经满了
  const r = goalReading(1999, 2000)
  assert.equal(r.label, '99%')
  assert.equal(r.over, false)
  assert.ok(r.barPct < 100)
})

test('目标进度：超目标报真实百分比，不封顶', () => {
  const r = goalReading(2600, 2000)
  assert.equal(r.label, '130%')
  assert.equal(r.over, true)
  assert.equal(r.barPct, 100) // 条子封顶，文案不封顶
  assert.equal(r.rawPct, 130)
})

test('目标进度：超 200% 改说「已超 N 字」', () => {
  assert.equal(goalReading(5000, 2000).label, '已超 3,000 字')
  // 200% 这条线本身还报百分比，过了才换口吻
  assert.equal(goalReading(4000, 2000).label, '200%')
})

test('目标进度：脏数据不炸（负数、NaN）', () => {
  assert.equal(goalReading(-5, 2000).label, '0%')
  assert.equal(goalReading(Number.NaN, 2000).label, '0%')
  assert.deepEqual(goalReading(100, -1), { rawPct: 0, barPct: 0, over: false, label: '' })
})
