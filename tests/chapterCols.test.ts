import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readCols, saveCols, clampCol, COL_DEFAULTS, COL_MIN, COL_MAX } from '../src/lib/chapterCols'

test('未存列宽回默认', () => {
  localStorage.clear()
  assert.deepEqual(readCols(1), COL_DEFAULTS)
})

test('保存后读回；越界钳制到上下限', () => {
  localStorage.clear()
  saveCols(1, { ...COL_DEFAULTS, goal: 200 })
  assert.equal(readCols(1).goal, 200)
  saveCols(1, { ...COL_DEFAULTS, goal: 9999 })
  assert.equal(readCols(1).goal, COL_MAX)
  saveCols(1, { ...COL_DEFAULTS, goal: 10 })
  assert.equal(readCols(1).goal, COL_MIN)
})

test('clampCol：非有限整数回默认，越界钳制', () => {
  assert.equal(clampCol('goal', NaN), COL_DEFAULTS.goal)
  assert.equal(clampCol('goal', 500), COL_MAX)
  assert.equal(clampCol('goal', 20), COL_MIN)
})

test('不同项目互相隔离', () => {
  localStorage.clear()
  saveCols(1, { ...COL_DEFAULTS, goal: 200 })
  saveCols(2, { ...COL_DEFAULTS, goal: 120 })
  assert.equal(readCols(1).goal, 200)
  assert.equal(readCols(2).goal, 120)
})
