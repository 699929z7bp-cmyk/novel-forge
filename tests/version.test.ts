import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { compareVersion, isNewerVersion, parseVersion } from '../src/lib/version'

test('parseVersion：补段、去 v 前缀、非法段兜底', () => {
  assert.deepEqual(parseVersion('1.2.3'), [1, 2, 3])
  assert.deepEqual(parseVersion('v2.1'), [2, 1, 0])
  assert.deepEqual(parseVersion('3'), [3, 0, 0])
  assert.deepEqual(parseVersion(''), [0, 0, 0])
})

test('compareVersion：新旧与相等', () => {
  assert.equal(compareVersion('1.0.0', '1.0.0'), 0)
  assert.equal(compareVersion('1.0.0', '1.0.1'), -1)
  assert.equal(compareVersion('1.2.9', '1.2.10'), -1)
  assert.equal(compareVersion('2.0.0', '1.9.9'), 1)
  assert.equal(compareVersion('1.10.0', '1.9.9'), 1)
})

test('isNewerVersion：latest 严格更新才为真', () => {
  assert.equal(isNewerVersion('0.1.0', '0.2.0'), true)
  assert.equal(isNewerVersion('0.2.0', '0.1.0'), false)
  assert.equal(isNewerVersion('0.1.0', '0.1.0'), false)
  assert.equal(isNewerVersion('1.0', '1.0.0'), false)
})