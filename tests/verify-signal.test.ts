import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { classifySignal } from '../src/lib/verify'

test('三个信号全 0 判「数据不足」，不判蓝海', () => {
  const r = classifySignal({ sameGenreInTop50: 0, topAvgWords: 0, newInRank90d: 0 })
  assert.equal(r.kind, 'na')
  assert.match(r.label, /数据不足/)
})

test('确实采样到 1 本同类时仍按蓝海处理', () => {
  const r = classifySignal({ sameGenreInTop50: 1, topAvgWords: 0, newInRank90d: 0 })
  assert.equal(r.kind, 'blue')
})
