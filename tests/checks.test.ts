import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_CHECKS, TYPE_LABEL, runChecks } from '../src/lib/checks'
import { makeChapter } from './support'

const run = (over: Partial<Parameters<typeof runChecks>[0]> = {}) =>
  runChecks({
    chapters: [],
    characters: [],
    constraints: [],
    numericFacts: [],
    config: DEFAULT_CHECKS,
    ...over,
  })

test('境界跨度：同章出现相差两级的境界名会报，只差一级不报', () => {
  const tiers = [{ name: '炼气' }, { name: '筑基' }, { name: '金丹' }]
  const far = run({
    tiers,
    chapters: [makeChapter(1, { index: 1, content: '他还在炼气，师兄已是金丹。' })],
  }).filter((i) => i.type === 'tier')
  assert.equal(far.length, 1)
  assert.deepEqual(far[0].hits, ['炼气', '金丹'])

  const near = run({
    tiers,
    chapters: [makeChapter(1, { index: 1, content: '炼气九层，摸到筑基的门槛。' })],
  }).filter((i) => i.type === 'tier')
  assert.equal(near.length, 0, '差一级不算跨界')
})

test('境界跨度：没传体系 / 体系只有一级时完全不动', () => {
  const chapters = [makeChapter(1, { index: 1, content: '他还在炼气，师兄已是金丹。' })]
  assert.equal(run({ chapters }).filter((i) => i.type === 'tier').length, 0)
  assert.equal(run({ chapters, tiers: [{ name: '炼气' }] }).filter((i) => i.type === 'tier').length, 0)
})

test('境界跨度：只有一两个字的境界名不进词表（避免「人」「道」这种误命中）', () => {
  const issues = run({
    tiers: [{ name: '人' }, { name: '仙' }, { name: '神' }],
    chapters: [makeChapter(1, { index: 1, content: '人人都在说神仙。' })],
  }).filter((i) => i.type === 'tier')
  assert.equal(issues.length, 0)
})

test('新类型在标签表里有名字（界面不会出现空白类型）', () => {
  assert.equal(TYPE_LABEL.tier, '境界')
})

/* ---------------- 7.7 数值：单位同义 + 容差 ---------------- */

const fact = (over: Record<string, unknown> = {}) => ({
  id: 1,
  projectId: 1,
  name: '小区',
  value: 7,
  unit: '栋',
  note: '',
  createdAt: 1,
  updatedAt: 1,
  ...over,
})

test('数值：内置单位同义（栋/幢）不报，「七幢」和登记值 7 一致', () => {
  const chapters = [makeChapter(1, { index: 1, content: '小区一共七幢楼，门都锁着。' })]
  assert.equal(
    run({ chapters, numericFacts: [fact() as never] }).filter((i) => i.type === 'numeric').length,
    0,
  )
  const wrong = [makeChapter(1, { index: 1, content: '小区一共九幢楼，门都锁着。' })]
  const hit = run({ chapters: wrong, numericFacts: [fact() as never] }).filter((i) => i.type === 'numeric')
  assert.equal(hit.length, 1, '数字不对还是要报')
})

test('数值：自填单位同义写法也认（登记「元」，正文写「块」）', () => {
  const chapters = [makeChapter(1, { index: 1, content: '物业费 2.8 块一平，别拖欠。' })]
  const f = fact({ name: '物业费', value: 2.8, unit: '元', unitAliases: ['块'], tolerance: 0 })
  assert.equal(run({ chapters, numericFacts: [f as never] }).filter((i) => i.type === 'numeric').length, 0)
})

test('数值：容差内不报，超出容差才报', () => {
  const chapters = [makeChapter(1, { index: 1, content: '小区一共一百一十栋楼。' })]
  const loose = fact({ value: 100, unit: '栋', tolerance: 20 })
  assert.equal(run({ chapters, numericFacts: [loose as never] }).filter((i) => i.type === 'numeric').length, 0)

  const tight = fact({ value: 100, unit: '栋', tolerance: 5 })
  assert.equal(run({ chapters, numericFacts: [tight as never] }).filter((i) => i.type === 'numeric').length, 1)
})

/* ---------------- 7.4 越级：正文明说越级，体系却没写规则 ---------------- */

test('越级：正文写「越级」而体系没写越级规则 → 报一条；写了规则不报', () => {
  const chapters = [makeChapter(1, { index: 1, content: '他直接越级挑战长老，没人拦。' })]
  const noRule = run({ chapters }).filter((i) => i.type === 'tier')
  assert.equal(noRule.length, 1)
  assert.match(noRule[0].title, /越级/)
  assert.equal(noRule[0].level, 'yellow')

  const withRule = run({ chapters, jumpRule: '可越级，但失败即顶替受害者' }).filter((i) => i.type === 'tier')
  assert.equal(withRule.length, 0)
})

test('越级：正文没提越级就不报（不拿关键词猜剧情）', () => {
  const chapters = [makeChapter(1, { index: 1, content: '他今天只是值班，什么也没发生。' })]
  assert.equal(run({ chapters }).filter((i) => i.type === 'tier').length, 0)
})

