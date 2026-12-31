import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SNAPSHOT_KEEP_DAYS, snapshotCutoff, snapshotsFor, shiftISO, trendOf, trendText, weekDigest,
} from '../src/lib/benchHistory'
import type { BenchmarkSnapshot } from '../src/db/types'

const snap = (patch: Partial<BenchmarkSnapshot> = {}): BenchmarkSnapshot => ({
  id: 1,
  projectId: 1,
  date: '2026-12-31',
  sourceBookId: 'b1',
  source: 'qidian',
  board: 'yuepiao',
  position: 10,
  createdAt: 1,
  ...patch,
})

test('shiftISO：跨月跨年都对，不看时区', () => {
  assert.equal(shiftISO('2026-12-31', -7), '2026-12-24')
  assert.equal(shiftISO('2026-03-05', -7), '2026-02-26')
  assert.equal(shiftISO('2026-01-01', -1), '2025-12-31')
  assert.equal(shiftISO('2026-12-31', 1), '2027-01-01')
})

test('snapshotCutoff：默认只留 30 天', () => {
  assert.equal(SNAPSHOT_KEEP_DAYS, 30)
  assert.equal(snapshotCutoff('2026-12-31'), '2026-12-01')
})

test('snapshotsFor：没 ID / 没名次的不记，同一次里重复的只留一条', () => {
  const out = snapshotsFor(7, '2026-12-31', [
    { sourceBookId: 'a', source: 'qidian', board: 'x', position: 3 },
    { sourceBookId: 'a', source: 'qidian', board: 'x', position: 4 },
    { sourceBookId: '', position: 9 },
    { sourceBookId: 'b', position: 0 },
    { sourceBookId: ' c ', position: 12.6 },
  ], 999)
  assert.equal(out.length, 2)
  assert.equal(out[0].sourceBookId, 'a')
  assert.equal(out[0].position, 3)
  assert.equal(out[1].sourceBookId, 'c')
  assert.equal(out[1].position, 13)
  assert.equal(out[1].projectId, 7)
  assert.equal(out[1].date, '2026-12-31')
  assert.equal(out[1].createdAt, 999)
})

test('trendOf：7 天前 12 名、现在 8 名 = 升 4', () => {
  const t = trendOf([
    snap({ date: '2026-12-20', position: 12 }),
    snap({ date: '2026-12-31', position: 8 }),
  ], 'b1', '2026-12-31')
  assert.ok(t)
  assert.equal(t.base, 12)
  assert.equal(t.current, 8)
  assert.equal(t.delta, 4)
  assert.equal(t.isNew, false)
  assert.equal(t.since, '2026-12-20')
})

test('trendOf：同一天多条取最后一条，不把刷新抖动算成趋势', () => {
  const t = trendOf([
    snap({ date: '2026-12-20', position: 12, createdAt: 1 }),
    snap({ date: '2026-12-31', position: 9, createdAt: 5 }),
    snap({ date: '2026-12-31', position: 6, createdAt: 9 }),
  ], 'b1', '2026-12-31')
  assert.equal(t?.current, 6)
  assert.equal(t?.delta, 6)
})

test('trendOf：不到 7 天就收录的，给 isNew 不给 delta', () => {
  const t = trendOf([
    snap({ date: '2026-12-28', position: 15 }),
    snap({ date: '2026-12-31', position: 11 }),
  ], 'b1', '2026-12-31')
  assert.ok(t)
  assert.equal(t.isNew, true)
  assert.equal(t.delta, undefined)
  assert.equal(t.base, undefined)
  assert.ok(trendText(t).includes('第一次'))
})

test('trendOf：名次没动是平，一句话写「没变」', () => {
  const t = trendOf([
    snap({ date: '2026-12-20', position: 7 }),
    snap({ date: '2026-12-31', position: 7 }),
  ], 'b1', '2026-12-31')
  assert.equal(t?.delta, 0)
  assert.ok(trendText(t!).includes('没变'))
})

test('trendOf：没有这本的历史返回 null，不编一个 0', () => {
  assert.equal(trendOf([snap()], 'other', '2026-12-31'), null)
  assert.equal(trendOf([], 'b1', '2026-12-31'), null)
})

test('weekDigest：升 / 降 / 平 / 新分开数，本数按书去重', () => {
  const d = weekDigest([
    snap({ sourceBookId: 'up', date: '2026-12-20', position: 20 }),
    snap({ sourceBookId: 'up', date: '2026-12-31', position: 15 }),
    snap({ sourceBookId: 'down', date: '2026-12-20', position: 3 }),
    snap({ sourceBookId: 'down', date: '2026-12-31', position: 9 }),
    snap({ sourceBookId: 'flat', date: '2026-12-20', position: 5 }),
    snap({ sourceBookId: 'flat', date: '2026-12-31', position: 5 }),
    snap({ sourceBookId: 'new', date: '2026-12-30', position: 30 }),
    snap({ sourceBookId: 'new', date: '2026-12-31', position: 28 }),
  ], '2026-12-31')
  assert.deepEqual(d, { up: 1, down: 1, flat: 1, fresh: 1, books: 4 })
})

test('weekDigest：台账空着时什么都不说', () => {
  assert.deepEqual(weekDigest([], '2026-12-31'), { up: 0, down: 0, flat: 0, fresh: 0, books: 0 })
})
