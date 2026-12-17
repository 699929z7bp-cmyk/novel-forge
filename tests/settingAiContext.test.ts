import test from 'node:test'
import assert from 'node:assert/strict'
import {
  conflictHints,
  goldenCostContext,
  planConstraintDrafts,
  worldContext,
  type SettingWorld,
} from '../src/lib/settingAiContext'

const world = (over: Partial<SettingWorld> = {}): SettingWorld => ({
  project: {
    title: '破钟',
    genreGroup: '玄幻',
    subGenres: ['东方玄幻'],
    pitch: '落魄少年靠一口破钟翻身',
    channel: '男频',
  },
  direction: null,
  dims: [],
  gfs: [],
  factions: [],
  terms: [],
  constraints: [],
  ...over,
})

test('上下文：带上已写下的世界观、势力、名词、已生效约束，并限定只写一个维度', () => {
  const ctx = worldContext(
    world({
      dims: [{ dimension: '地理', content: '东域三山夹一河' }],
      gfs: [{ name: '破钟', ability: '回拨三息', boundary: '夜里无效', cost: '折寿' }],
      factions: [{ name: '青云宗', ideology: '唯我独尊', stance: '东域霸主' }],
      terms: [{ name: '灵石', type: '物品', definition: '通用货币' }],
      constraints: [
        { label: '夜里不能用钟', abilityKeyword: '破钟', forbidKeyword: '夜里' },
        { label: '没填关键词的', abilityKeyword: '破钟', forbidKeyword: '' },
      ],
    }),
    '规则',
  )
  assert.match(ctx, /书名：破钟/)
  assert.match(ctx, /东域三山夹一河/)
  assert.match(ctx, /破钟/)
  assert.match(ctx, /青云宗/)
  assert.match(ctx, /灵石/)
  assert.match(ctx, /夜里不能用钟/)
  assert.doesNotMatch(ctx, /没填关键词的/, '没填关键词的约束不算生效')
  assert.match(ctx, /只写「规则」/)
})

test('上下文：没有方向档时不多出空行，空库也能拼出可用上下文', () => {
  const ctx = worldContext(world(), '地理')
  assert.match(ctx, /已有世界观：无/)
  assert.match(ctx, /只写「地理」/)
  assert.doesNotMatch(ctx, /基调/)
})

test('上下文：金手指代价只落在已有的东西上', () => {
  const ctx = goldenCostContext(world({ factions: [{ name: '青云宗', ideology: '', stance: '' }], terms: [{ name: '灵石', type: '物品', definition: '' }] }), {
    name: '破钟',
    ability: '回拨三息',
    boundary: '',
    cost: '',
  })
  assert.match(ctx, /青云宗/)
  assert.match(ctx, /灵石/)
  assert.match(ctx, /不要凭空造一套新的货币或组织/)
})

test('冲突预检：撞禁区词会报，干净候选不报', () => {
  const w = world({ constraints: [{ label: '夜里不能用钟', abilityKeyword: '破钟', forbidKeyword: '白天|正午' }] })
  assert.equal(conflictHints('破钟在白天也能用', w).length, 1)
  assert.equal(conflictHints('破钟在夜里能用', w).length, 0)
})

test('冲突预检：同名不同定义会报，数字和登记值不一致会报', () => {
  const w = world({ terms: [{ name: '灵石', type: '物品', definition: '下品灵石十枚换一枚中品' }] })
  const hints = conflictHints('灵石是一种发光的矿石，青云宗有三千灵石', w, [{ name: '灵石', value: 100 }])
  assert.ok(hints.some((h) => h.with.includes('灵石')), '应当报名词/数值对不上')
  assert.ok(hints.length >= 2)
})

test('冲突预检：空候选直接返回空', () => {
  assert.deepEqual(conflictHints('   ', world()), [])
})

test('约束抽取：句子里有实体名才建，能力词用金手指名', () => {
  const drafts = planConstraintDrafts(
    [
      { name: '破钟', boundary: '夜里不能回拨时间', failCondition: '离开青云宗就失效' },
      { name: '断剑', boundary: '心情好的时候不能用', failCondition: '' },
    ],
    { terms: ['灵石'], factions: ['青云宗'] },
  )
  assert.equal(drafts.length, 2)
  assert.deepEqual(drafts[0], { label: '夜里不能回拨时间', abilityKeyword: '破钟', forbidKeyword: '夜里' })
  assert.deepEqual(drafts[1], { label: '离开青云宗就失效', abilityKeyword: '破钟', forbidKeyword: '青云宗' })
})

test('约束抽取：抽不出禁区词就不建（不给约束词典塞死行）', () => {
  const drafts = planConstraintDrafts([{ name: '断剑', boundary: '心情好的时候不能用', failCondition: '一旦犹豫就断' }], {})
  assert.deepEqual(drafts, [])
})

test('约束抽取：同一个金手指里重复的条款只建一条', () => {
  const drafts = planConstraintDrafts([{ name: '破钟', boundary: '夜里无效；夜里无效', failCondition: '' }], {})
  assert.equal(drafts.length, 1)
})

test('上下文：力量体系的等级与「与金手指的关系」也进上下文（7.4 关系接下游）', () => {
  const ctx = worldContext(
    world({
      power: { tiers: ['见习值守', '值守人', '代班人'], relation: '体系内的加速器', jumpRule: '可越级，代价翻倍' },
    }),
    '规则',
  )
  assert.match(ctx, /力量体系（从低到高）：见习值守 → 值守人 → 代班人/)
  assert.match(ctx, /体系与金手指的关系：体系内的加速器/)

  const cost = goldenCostContext(
    world({ power: { tiers: [], relation: '体系外的规则漏洞', jumpRule: '' } }),
    { name: '破钟', ability: '回拨三息', boundary: '夜里无效', cost: '' },
  )
  assert.match(cost, /代价必须落在这层关系里/)
})