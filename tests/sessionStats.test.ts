import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { formatDuration, charsPerMinute } from '../src/lib/sessionStats'

test('时长：不足一分钟显示 <1 分钟，不给 0', () => {
  assert.equal(formatDuration(0), '<1 分钟')
  assert.equal(formatDuration(59_000), '<1 分钟')
  assert.equal(formatDuration(-5), '<1 分钟')
})

test('时长：分钟 / 小时 / 小时+分', () => {
  assert.equal(formatDuration(60_000), '1 分钟')
  assert.equal(formatDuration(90_000), '1 分钟')
  assert.equal(formatDuration(3_600_000), '1 小时')
  assert.equal(formatDuration(5_400_000), '1 小时 30 分')
})

test('速度：字数/分钟，不足一分钟按一分钟算，避免天文数字', () => {
  assert.equal(charsPerMinute(0, 0), 0)
  assert.equal(charsPerMinute(-5, 60_000), 0)
  assert.equal(charsPerMinute(300, 10_000), 300) // 10 秒写 300 字，按 1 分钟
  assert.equal(charsPerMinute(600, 120_000), 300)
})
