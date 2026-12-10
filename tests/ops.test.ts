import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { todayStatus, IDLE_LIMIT_DAYS } from '../src/lib/ops'

const DAY = 86400000
const NOW = 1_700_000_000_000

test('未设日更：不判缺口，标记中性', () => {
  const r = todayStatus({ dailyWords: 0, todayWords: 0, lastWrite: null, now: NOW })
  assert.equal(r.tone, 'neutral')
  assert.equal(r.gap, 0)
})

test('今日达标：brand，缺口为 0', () => {
  const r = todayStatus({ dailyWords: 6000, todayWords: 6000, lastWrite: NOW - DAY, now: NOW })
  assert.equal(r.tone, 'brand')
  assert.equal(r.gap, 0)
  assert.match(r.label, /达标/)
})

test('todayWords 超目标也算达标，缺口不为负', () => {
  const r = todayStatus({ dailyWords: 6000, todayWords: 7200, lastWrite: NOW - DAY, now: NOW })
  assert.equal(r.tone, 'brand')
  assert.equal(r.gap, 0)
})

test('今天写了但没到目标、且近期动过：warn 并给出缺口', () => {
  const r = todayStatus({ dailyWords: 6000, todayWords: 2000, lastWrite: NOW - DAY, now: NOW })
  assert.equal(r.tone, 'warn')
  assert.equal(r.gap, 4000)
  assert.match(r.label, /还差 4,000 字/)
})

test('超过 3 天没动笔：danger 搁置，天数按整天算', () => {
  const r = todayStatus({
    dailyWords: 6000,
    todayWords: 0,
    lastWrite: NOW - (IDLE_LIMIT_DAYS + 1) * DAY,
    now: NOW,
  })
  assert.equal(r.tone, 'danger')
  assert.match(r.label, /搁置 4 天/)
})

test('刚好满 3 天即进入搁置；差一天仍是 warn', () => {
  const at3 = todayStatus({ dailyWords: 6000, todayWords: 0, lastWrite: NOW - 3 * DAY, now: NOW })
  assert.equal(at3.tone, 'danger')
  const under = todayStatus({ dailyWords: 6000, todayWords: 0, lastWrite: NOW - 2 * DAY, now: NOW })
  assert.equal(under.tone, 'warn')
})