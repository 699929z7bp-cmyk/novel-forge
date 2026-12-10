import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { planStatus } from '../src/lib/ops'

const TODAY = '2026-12-09'

test('已发布：brand，不再参与逾期判断', () => {
  const r = planStatus({ published: true, date: '2026-12-05', today: TODAY })
  assert.equal(r.tone, 'brand')
  assert.equal(r.label, '已发布')
})

test('早于今天：danger 逾期，天数取正', () => {
  const r = planStatus({ published: false, date: '2026-12-05', today: TODAY })
  assert.equal(r.tone, 'danger')
  assert.equal(r.daysLeft, -4)
  assert.match(r.label, /逾期 4 天/)
})

test('当天：warn 今天发布', () => {
  const r = planStatus({ published: false, date: TODAY, today: TODAY })
  assert.equal(r.tone, 'warn')
  assert.equal(r.daysLeft, 0)
})

test('1–2 天内：warn 临近', () => {
  const r = planStatus({ published: false, date: '2026-12-11', today: TODAY })
  assert.equal(r.tone, 'warn')
  assert.equal(r.daysLeft, 2)
})

test('更远：neutral 剩 N 天', () => {
  const r = planStatus({ published: false, date: '2026-12-20', today: TODAY })
  assert.equal(r.tone, 'neutral')
  assert.equal(r.daysLeft, 11)
})