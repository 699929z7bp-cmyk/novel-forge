import test from 'node:test'
import assert from 'node:assert/strict'
import { allow, reset } from '../src/ratelimit.ts'

test('限流：额度内放行，超过就挡', () => {
  reset()
  const t0 = 1_000_000
  for (let i = 0; i < 3; i++) assert.equal(allow('u1', 3, t0 + i), true, `第 ${i + 1} 次应放行`)
  assert.equal(allow('u1', 3, t0 + 10), false, '第 4 次必须挡')
})

test('限流：不同用户互不影响', () => {
  reset()
  const t0 = 2_000_000
  assert.equal(allow('a', 1, t0), true)
  assert.equal(allow('a', 1, t0 + 1), false)
  assert.equal(allow('b', 1, t0 + 2), true, 'b 的额度不能被 a 用掉')
})

test('限流：过了一分钟就恢复', () => {
  reset()
  const t0 = 3_000_000
  assert.equal(allow('c', 1, t0), true)
  assert.equal(allow('c', 1, t0 + 59_000), false)
  assert.equal(allow('c', 1, t0 + 61_000), true, '窗口滑过去就该放过')
})
