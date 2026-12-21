import test from 'node:test'
import assert from 'node:assert/strict'
import { BIG_BATCH, armLabel, needsArm } from '../src/lib/batchArm'

test('batchArm: 小范围不添一步', () => {
  assert.equal(needsArm(3, false), false)
  assert.equal(needsArm(BIG_BATCH - 1, false), false)
})

test('batchArm: 到 50 章就要 arm，arm 过就放行', () => {
  assert.equal(needsArm(BIG_BATCH, false), true)
  assert.equal(needsArm(1500, false), true)
  assert.equal(needsArm(1500, true), false)
})

test('batchArm: 没命中的章不该让人多点一下', () => {
  assert.equal(needsArm(0, false), false)
})

test('batchArm: 按钮文案把章数和处数都说出来', () => {
  assert.equal(armLabel(312, 987), '确认改 312 章 987 处')
})
