import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { cloudStatus } from '../src/lib/syncStatus'

test('云端状态：没登录说未连接，不冒充已上云', () => {
  const s = cloudStatus({ phase: 'off', pending: 0 })
  assert.equal(s.text, '未连接')
  assert.equal(s.tone, 'warn')
  assert.match(s.title, /只在这台设备/)
})

test('云端状态：令牌过期说登录失效，并说明改动没丢', () => {
  const s = cloudStatus({ phase: 'off', error: '登录已过期，重新登录一次', pending: 12 })
  assert.equal(s.text, '登录失效')
  assert.equal(s.tone, 'warn')
  assert.match(s.title, /改动仍在本机/)
  // 任何情况下都不能在令牌失效时显示「已上云」
  assert.notEqual(s.text, '已上云')
})

test('云端状态：同步中、离线、失败三种中间态各自成立', () => {
  assert.equal(cloudStatus({ phase: 'syncing', pending: 3 }).text, '同步中')
  assert.equal(cloudStatus({ phase: 'syncing', pending: 3 }).tone, 'busy')

  const offline = cloudStatus({ phase: 'offline', pending: 12 })
  assert.equal(offline.text, '离线 · 12 条待推')
  assert.equal(offline.short, '离线 12')
  assert.equal(offline.tone, 'warn')

  const failed = cloudStatus({ phase: 'idle', error: '网络断了', pending: 3 })
  assert.equal(failed.text, '同步失败')
  assert.match(failed.title, /没丢/)
})

test('云端状态：outbox 没数出来时先核对，不提前下结论', () => {
  const s = cloudStatus({ phase: 'idle', pending: null })
  assert.equal(s.text, '核对中')
  assert.equal(s.tone, 'muted')
})

test('云端状态：有积压就说条数，清空才说已上云', () => {
  const pending = cloudStatus({ phase: 'idle', pending: 7 })
  assert.equal(pending.text, '7 条待推')
  assert.equal(pending.short, '7 待推')
  assert.equal(pending.tone, 'warn')

  const done = cloudStatus({ phase: 'idle', pending: 0 })
  assert.equal(done.text, '已上云')
  assert.equal(done.tone, 'ok')
})

test('云端状态：浏览器报离线优先于「队列为空」', () => {
  const s = cloudStatus({ phase: 'idle', pending: 0, online: false })
  assert.equal(s.text, '离线')
  assert.notEqual(s.text, '已上云')
})