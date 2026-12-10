import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  activeFestival,
  detectFestival,
  readFestivalEnabled,
  saveFestivalEnabled,
} from '../src/lib/festival'

const d = (s: string) => new Date(s + 'T12:00:00')

test('公历节日边界', () => {
  assert.equal(detectFestival(d('2026-12-31')), 'newyear')
  assert.equal(detectFestival(d('2026-01-01')), 'newyear')
  assert.equal(detectFestival(d('2026-10-01')), 'national')
  assert.equal(detectFestival(d('2026-10-07')), 'national')
  assert.equal(detectFestival(d('2026-12-25')), 'christmas')
  assert.equal(detectFestival(d('2026-02-14')), 'valentine')
  assert.equal(detectFestival(d('2026-03-15')), null)
})

test('农历节日对照表锚点（公历对照）', () => {
  // 2024
  assert.equal(detectFestival(d('2024-02-10')), 'spring')
  assert.equal(detectFestival(d('2024-06-10')), 'dragon')
  assert.equal(detectFestival(d('2024-08-10')), 'qixi')
  assert.equal(detectFestival(d('2024-09-17')), 'midautumn')
  // 2025
  assert.equal(detectFestival(d('2025-01-29')), 'spring')
  assert.equal(detectFestival(d('2025-05-31')), 'dragon')
  assert.equal(detectFestival(d('2025-08-29')), 'qixi')
  assert.equal(detectFestival(d('2025-10-06')), 'midautumn')
  // 2026
  assert.equal(detectFestival(d('2026-02-17')), 'spring')
  assert.equal(detectFestival(d('2026-06-19')), 'dragon')
  assert.equal(detectFestival(d('2026-08-19')), 'qixi')
  assert.equal(detectFestival(d('2026-09-25')), 'midautumn')
})

test('开关关闭时 activeFestival 返回 null，开启后恢复', () => {
  saveFestivalEnabled(false)
  assert.equal(readFestivalEnabled(), false)
  assert.equal(activeFestival(d('2024-09-17')), null)
  saveFestivalEnabled(true)
  assert.ok(activeFestival(d('2024-09-17')))
})