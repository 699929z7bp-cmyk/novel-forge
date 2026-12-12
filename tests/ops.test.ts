import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { todayStatus, IDLE_LIMIT_DAYS, weekCompare, opsStats } from '../src/lib/ops'

const DAY = 86400000
const NOW = 1_700_000_000_000

test('未设日更：不判缺口，标记中性', () => {
  const r = todayStatus({ dailyWords: 0, todayWords: 0, lastWrite: null, now: NOW })
  assert.equal(r.tone, 'neutral')
  assert.equal(r.gap, 0)
})

test('从没动笔（lastWrite 缺省/0）：neutral 未动笔，不判搁置也不报差字', () => {
  const r = todayStatus({ dailyWords: 6000, todayWords: 0, lastWrite: 0, now: NOW })
  assert.equal(r.tone, 'neutral')
  assert.match(r.label, /未动笔/)
  assert.equal(r.gap, 0)
  const r2 = todayStatus({ dailyWords: 6000, todayWords: 0, lastWrite: null, now: NOW })
  assert.equal(r2.tone, 'neutral')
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

const TODAY = '2026-12-10'
const dayOffset = (i: number) => {
  const d = new Date(2026, 11, 10 - i)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
const rowsOf = (thisWeek: number, lastWeek: number) => {
  const rows: { date: string; words: number }[] = []
  for (let i = 0; i < 7; i++) rows.push({ date: dayOffset(i), words: thisWeek })
  for (let i = 7; i < 14; i++) rows.push({ date: dayOffset(i), words: lastWeek })
  return rows
}

test('周对比：本周近 7 天、上周前 7 天，按台账求和并算环比涨幅', () => {
  const r = weekCompare(rowsOf(100, 50), TODAY)
  assert.equal(r.thisWeek, 700)
  assert.equal(r.lastWeek, 350)
  assert.equal(r.gapPct, 100)
})

test('周对比：上周无记录时不硬算涨幅，gapPct 为 null', () => {
  const r = weekCompare(rowsOf(100, 0), TODAY)
  assert.equal(r.thisWeek, 700)
  assert.equal(r.lastWeek, 0)
  assert.equal(r.gapPct, null)
})

test('周对比：本周少于上周时涨幅为负', () => {
  const r = weekCompare(rowsOf(100, 200), TODAY)
  assert.equal(r.gapPct, -50)
})

test('opsStats：累计收藏与收入按台账求和，缺收藏按 0 计', () => {
  const rows = [
    { date: '2026-12-08', words: 2000, reads: 100, favorites: 12, income: 30 },
    { date: '2026-12-09', words: 2000, reads: 90, favorites: 8, income: 20 },
  ]
  const s = opsStats(rows, 6000)
  assert.equal(s.totalFavorites, 20)
  assert.equal(s.totalIncome, 50)
})