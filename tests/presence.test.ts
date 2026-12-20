import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { othersIn, presenceKey, PRESENCE_TTL } from '../src/lib/presence'

test('批量改之前问「这几章里谁在写」：只报有人在的章', () => {
  const now = 1_800_000_000_000
  const pid = 42
  localStorage.setItem(presenceKey(pid, 11), JSON.stringify({ 别人: now }))
  localStorage.setItem(presenceKey(pid, 12), JSON.stringify({ 我自己: now }))
  localStorage.setItem(presenceKey(pid, 13), JSON.stringify({ 别人: now, 我自己: now }))
  const hit = othersIn(pid, [11, 12, 13, 14], '我自己', now)
  assert.deepEqual(hit, [11, 13], '12 只有我自己、14 没人，都不该报')
  localStorage.clear()
})

test('超过 30 秒没心跳的不算「还在写」', () => {
  const now = 1_800_000_000_000
  const pid = 7
  localStorage.setItem(presenceKey(pid, 5), JSON.stringify({ 别人: now - PRESENCE_TTL - 1 }))
  localStorage.setItem(presenceKey(pid, 6), JSON.stringify({ 别人: now - PRESENCE_TTL + 1000 }))
  const hit = othersIn(pid, [5, 6], '我自己', now)
  assert.deepEqual(hit, [6])
  localStorage.clear()
})

test('本机没登录名时不乱提示', () => {
  const now = 1_800_000_000_000
  localStorage.setItem(presenceKey(9, 1), JSON.stringify({ 别人: now }))
  assert.deepEqual(othersIn(9, [1], '', now), [])
  localStorage.clear()
})
