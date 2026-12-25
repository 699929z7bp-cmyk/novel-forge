import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  activeFestival,
  detectFestival,
  FESTIVALS,
  readFestivalEnabled,
  readFestivalPreview,
  saveFestivalEnabled,
  saveFestivalPreview,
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

test('试看：不等节日也能挂上指定节日，清掉后回到日期', () => {
  saveFestivalEnabled(true)
  saveFestivalPreview(null)
  assert.equal(readFestivalPreview(), null)
  // 三月十五不是节日
  assert.equal(activeFestival(d('2026-03-15')), null)

  saveFestivalPreview('spring')
  assert.equal(readFestivalPreview(), 'spring')
  assert.equal(activeFestival(d('2026-03-15'))?.id, 'spring')

  saveFestivalPreview('christmas')
  assert.equal(activeFestival(d('2026-03-15'))?.id, 'christmas')

  saveFestivalPreview(null)
  assert.equal(activeFestival(d('2026-03-15')), null)
  assert.equal(activeFestival(d('2026-12-25'))?.id, 'christmas')
})

test('试看不越过总开关：关掉氛围时试看也不显示', () => {
  saveFestivalPreview('midautumn')
  saveFestivalEnabled(false)
  assert.equal(activeFestival(d('2026-03-15')), null)
  saveFestivalEnabled(true)
  assert.equal(activeFestival(d('2026-03-15'))?.id, 'midautumn')
  saveFestivalPreview(null)
})

test('节日名、装饰与配色都不空，rank 唯一', () => {
  const ids = new Set<string>()
  const ranks = new Set<number>()
  for (const f of FESTIVALS) {
    assert.ok(f.name.trim(), f.id + ' 缺名字')
    assert.ok(f.tagline.trim(), f.id + ' 缺 tagline')
    assert.equal(f.tone.length, 2, f.id + ' 配色不是两色')
    for (const c of f.tone) assert.match(c, /^#[0-9a-fA-F]{6}$/, f.id + ' 配色不是 #rrggbb')
    assert.ok(!ids.has(f.id), '重复 id ' + f.id)
    assert.ok(!ranks.has(f.rank), '重复 rank ' + f.rank)
    ids.add(f.id)
    ranks.add(f.rank)
  }
})
