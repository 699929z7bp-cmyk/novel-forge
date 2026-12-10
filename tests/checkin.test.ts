import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { checkinGrid, levelOf } from '../src/lib/checkin'

test('levelOf 按字数分四档', () => {
  assert.equal(levelOf(0), 0)
  assert.equal(levelOf(300), 1)
  assert.equal(levelOf(900), 2)
  assert.equal(levelOf(2000), 3)
  assert.equal(levelOf(5000), 4)
})

test('网格覆盖最近 N 周，未记字为空格', () => {
  const g = checkinGrid([{ date: '2026-12-10', words: 1200 }], '2026-12-10', 12)
  assert.equal(g.days.length, 84)
  assert.equal(g.activeDays, 1)
  assert.equal(g.bestStreak, 1)
  const todayCell = g.days[g.days.length - 1]
  assert.equal(todayCell.date, '2026-12-10')
  assert.equal(todayCell.level, 2)
})

test('最长连续记字按相邻日期累计，断档重开', () => {
  const rows = [
    { date: '2026-12-06', words: 500 },
    { date: '2026-12-07', words: 500 },
    { date: '2026-12-08', words: 500 },
    { date: '2026-12-10', words: 500 }, // 09 断档
  ]
  const g = checkinGrid(rows, '2026-12-10', 12)
  assert.equal(g.activeDays, 4)
  assert.equal(g.bestStreak, 3)
})

test('空台账：网格全空、无活跃、无连更', () => {
  const g = checkinGrid([], '2026-12-10', 12)
  assert.equal(g.days.length, 84)
  assert.equal(g.activeDays, 0)
  assert.equal(g.bestStreak, 0)
  assert.ok(g.days.every((d) => d.level === 0 && !d.filled))
})
