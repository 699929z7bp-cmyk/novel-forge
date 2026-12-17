import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { outlineStatus } from '../src/lib/outlineStatus'
import { makeVolume } from './support'

const full = { goal: '目标', conflict: '冲突', climax: '高潮', hook: '钩子' }

test('空卷：未起步、未完成，缺口是还没分卷', () => {
  const s = outlineStatus([])
  assert.equal(s.started, false)
  assert.equal(s.done, false)
  assert.equal(s.fourDone, false)
  assert.equal(s.allRanged, false)
  assert.equal(s.blocking, 0)
  assert.equal(s.val, '未分卷')
  assert.deepEqual(s.gaps.map((g) => g.key), ['no-volume'])
})

test('空壳卷：起步了，但四件事和章范围都缺，不算完成', () => {
  const s = outlineStatus([makeVolume(1, { index: 1 })])
  assert.equal(s.started, true)
  assert.equal(s.done, false)
  assert.equal(s.fourDone, false)
  assert.equal(s.allRanged, false)
  assert.deepEqual(s.gaps.map((g) => g.key), ['four-thin', 'no-range'])
})

test('四件事写全但没标章范围：仍不算完成', () => {
  const s = outlineStatus([makeVolume(1, { index: 1, ...full })])
  assert.equal(s.fourDone, true)
  assert.equal(s.allRanged, false)
  assert.equal(s.done, false)
  assert.deepEqual(s.gaps.map((g) => g.key), ['no-range'])
})

test('四件事写全、区间合法且无红线：完成', () => {
  const vols = [
    makeVolume(1, { index: 1, ...full, fromChapter: 1, toChapter: 30 }),
    makeVolume(1, { index: 2, ...full, fromChapter: 31, toChapter: 60 }),
  ]
  const s = outlineStatus(vols)
  assert.equal(s.started, true)
  assert.equal(s.fourDone, true)
  assert.equal(s.allRanged, true)
  assert.equal(s.blocking, 0)
  assert.equal(s.done, true)
  assert.deepEqual(s.gaps, [])
  assert.equal(s.val, '2 卷')
})

test('有红线矛盾：即使四件事和区间齐全，仍不算完成', () => {
  const vols = [makeVolume(1, { index: 1, ...full, fromChapter: 1, toChapter: 30 })]
  const s = outlineStatus(vols, [{ key: 'overlap-1-2', level: 'red', title: '重叠', detail: '' }])
  assert.equal(s.blocking, 1)
  assert.equal(s.done, false)
  assert.ok(s.gaps.some((g) => g.key === 'red'))
})

test('区间填了非法值（负数/小数）：视为没标合法范围', () => {
  const s = outlineStatus([makeVolume(1, { index: 1, ...full, fromChapter: -3, toChapter: 10 })])
  assert.equal(s.allRanged, false)
  assert.equal(s.done, false)
})
