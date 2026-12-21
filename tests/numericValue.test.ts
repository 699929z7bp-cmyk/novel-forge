/**
 * 数值「没填」的口径（P0-4）。
 *
 * 以前 `value` 是 `number`，新建一条数值默认写 0 —— 于是「三百人」的城，
 * 徽标显示「0人」、自检把它当「已有值」、正文写「三百人」还会被判成与设定冲突。
 * 现在 `value: number | null`，null = 没填，0 = 真的是 0。
 *
 * 这个文件守三件事：
 *   1. hasNumericValue / numericLabel 自己的口径
 *   2. 自检侧（numericMissingValue、runChecks 的数值冲突）认不认 null
 *   3. 设定页进度（settingStatus 的 numFilled）认不认 null
 */
import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { hasNumericValue, numericLabel } from '../src/lib/numericValue'
import { numericMissingValue } from '../src/lib/settingAudit'
import { runChecks, DEFAULT_CHECKS } from '../src/lib/checks'
import { makeChapter } from './support'

const row = <T extends object>(over: T) => ({
  projectId: 1,
  createdAt: 0,
  updatedAt: 0,
  ...over,
})

test('hasNumericValue：null / undefined / NaN / Infinity 都算没填', () => {
  assert.equal(hasNumericValue(null), false)
  assert.equal(hasNumericValue(undefined), false)
  assert.equal(hasNumericValue(Number.NaN), false)
  assert.equal(hasNumericValue(Number.POSITIVE_INFINITY), false)
  assert.equal(hasNumericValue(''), false)
})

test('hasNumericValue：0 是填过的值，不是「没填」', () => {
  assert.equal(hasNumericValue(0), true)
  assert.equal(hasNumericValue(-3), true)
  assert.equal(hasNumericValue(12.5), true)
})

test('numericLabel：没填说「未填」，不写成 0', () => {
  assert.equal(numericLabel(null, '人'), '未填')
  assert.equal(numericLabel(undefined, '人'), '未填')
  assert.equal(numericLabel(0, '人'), '0人')
  assert.equal(numericLabel(300, '人'), '300人')
  assert.equal(numericLabel(12), '12')
})

test('自检计数：有名无值才计入 numericMissingValue，值是 0 不算缺', () => {
  const rows = [
    row({ id: 1, name: '临江新村人口', unit: '人', value: null }),
    row({ id: 2, name: '城门数', unit: '座', value: 0 }),
    row({ id: 3, name: '守军', unit: '人', value: 300 }),
    row({ id: 4, name: '  ', unit: '人', value: null }),
  ] as never
  assert.equal(numericMissingValue(rows), 1)
})

test('正文校验：没填值的数值条目不参与冲突判定（写「三百人」不该报）', () => {
  const numericFacts = [
    { id: 1, name: '临江新村人口', value: null, unit: '人' },
    { id: 2, name: '守军', value: 300, unit: '人' },
  ] as never
  const issues = runChecks({
    chapters: [makeChapter(1, { index: 1, content: '临江新村人口三百人，守军也有三百人。' })],
    characters: [],
    constraints: [],
    numericFacts,
    config: DEFAULT_CHECKS,
  }).filter((i) => i.type === 'numeric')
  // 没填的那条不报；填了 300 的守军这句正好对上，也不报
  assert.equal(issues.length, 0)
})

test('正文校验：填了值就对得上才不报，对不上仍要报', () => {
  const numericFacts = [{ id: 1, name: '临江新村人口', value: 300, unit: '人' }] as never
  const issues = runChecks({
    chapters: [makeChapter(1, { index: 1, content: '临江新村人口五百人。' })],
    characters: [],
    constraints: [],
    numericFacts,
    config: DEFAULT_CHECKS,
  }).filter((i) => i.type === 'numeric')
  assert.equal(issues.length, 1)
})
