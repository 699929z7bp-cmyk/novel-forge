import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { auditCounts, auditSettings, type AuditInput } from '../src/lib/settingAudit'
import type { RefSummary } from '../src/lib/settingIndex'

const t0 = 1700000000000

const summary = (firstIndex: number | null, chapters = 1): RefSummary => ({
  chapters,
  total: chapters,
  firstIndex,
  hits: firstIndex == null ? [] : [{ chapterId: firstIndex, chapterIndex: firstIndex, count: 1 }],
})

const empty = (): AuditInput => ({
  terms: [],
  factions: [],
  goldenFingers: [],
  characters: [],
  numerics: [],
  world: [],
  constraints: [],
  refs: {},
})

test('自检：没名字是红，缺定义是黄', () => {
  const items = auditSettings({
    ...empty(),
    terms: [
      { id: 1, projectId: 1, name: '  ', type: '地名', definition: '', createdAt: t0, updatedAt: t0 },
      { id: 2, projectId: 1, name: '青云宗', type: '组织', definition: '', createdAt: t0, updatedAt: t0 },
    ],
  })
  const unnamed = items.filter((x) => x.kind === 'unnamed')
  const noDef = items.filter((x) => x.kind === 'empty')
  assert.equal(unnamed.length, 1)
  assert.equal(unnamed[0].level, 'red')
  assert.equal(noDef.length, 1)
  assert.equal(noDef[0].name, '青云宗')
})

test('自检：别名撞车两边各报一条，同一个条目自己的重复别名不报', () => {
  const items = auditSettings({
    ...empty(),
    terms: [
      { id: 1, projectId: 1, name: '青云宗', type: '组织', definition: 'x', aliases: ['青云', '青云'], createdAt: t0, updatedAt: t0 },
      { id: 2, projectId: 1, name: '青云门', type: '组织', definition: 'y', aliases: ['青云'], createdAt: t0, updatedAt: t0 },
    ],
  })
  const alias = items.filter((x) => x.kind === 'alias')
  assert.equal(alias.length, 2, '两条各报一条')
  assert.match(alias[0].detail, /青云/)
})

test('自检：同一维度两条 → 两条都报（7.1 维度唯一）', () => {
  const items = auditSettings({
    ...empty(),
    world: [
      { id: 9, projectId: 1, dimension: '地理', content: 'x', revealVolume: 1, order: 1, createdAt: t0, updatedAt: t0 },
      { id: 10, projectId: 1, dimension: '地理', content: 'y', revealVolume: 1, order: 2, createdAt: t0, updatedAt: t0 },
      { id: 11, projectId: 1, dimension: '规则', content: 'z', revealVolume: 1, order: 3, createdAt: t0, updatedAt: t0 },
    ],
  })
  const dup = items.filter((x) => x.kind === 'dimension')
  assert.equal(dup.length, 2)
  assert.equal(dup[0].level, 'red')
  assert.equal(dup[0].tab, '世界观')
  assert.match(dup[0].detail, /地理/)
})

test('自检：金手指没标首次使用章报一条；标得太晚报一条；标得早不报', () => {
  const gf = (id: number, awakeningChapter: number | null) => ({
    id,
    projectId: 1,
    name: '夜班表',
    ability: 'a',
    boundary: 'b',
    cost: 'c',
    growthPath: 'd',
    failCondition: 'e',
    counter: 'f',
    revealVolume: 1,
    awakeningChapter,
    createdAt: t0,
    updatedAt: t0,
  })
  // 20 章正文 → 太晚线是 max(3, ceil(20*0.15)) = 3
  const none = auditSettings({ ...empty(), goldenFingers: [gf(1, null)], chapterCount: 20 })
  assert.equal(none.filter((x) => x.kind === 'late').length, 1)
  assert.match(none.filter((x) => x.kind === 'late')[0].detail, /没标/)

  const late = auditSettings({ ...empty(), goldenFingers: [gf(1, 7)], chapterCount: 20 })
  assert.equal(late.filter((x) => x.kind === 'late').length, 1)
  assert.match(late.filter((x) => x.kind === 'late')[0].detail, /第 7 章/)

  const early = auditSettings({ ...empty(), goldenFingers: [gf(1, 2)], chapterCount: 20 })
  assert.equal(early.filter((x) => x.kind === 'late').length, 0)

  // 一章正文都没有时，不拿「太晚」吓人
  const noChapters = auditSettings({ ...empty(), goldenFingers: [gf(1, null)], chapterCount: 0 })
  assert.equal(noChapters.filter((x) => x.kind === 'late').length, 0)
})

test('自检：有等级表但没写「与金手指的关系」→ 报一条；写了不报', () => {
  const withEmpty = auditSettings({
    ...empty(),
    tiers: [{ name: '见习值守', revealVolume: 1 }],
    powerRelation: '  ',
  })
  const r = withEmpty.filter((x) => x.kind === 'relation')
  assert.equal(r.length, 1)
  assert.equal(r[0].tab, '力量体系')

  const filled = auditSettings({
    ...empty(),
    tiers: [{ name: '见习值守', revealVolume: 1 }],
    powerRelation: '体系内的加速器',
  })
  assert.equal(filled.filter((x) => x.kind === 'relation').length, 0)

  assert.equal(
    auditSettings({ ...empty(), powerRelation: '' }).filter((x) => x.kind === 'relation').length,
    0,
    '没有等级表就不谈关系',
  )
})

test('自检：等级表也按「释放卷」口径报 —— 没标卷、标了不存在的卷', () => {
  const items = auditSettings({
    ...empty(),
    tiers: [
      { name: '见习值守', revealVolume: null },
      { name: '值守人', revealVolume: 9 },
    ],
    volumeCount: 3,
    powerRelation: 'x',
  })
  const vol = items.filter((x) => x.kind === 'volume')
  assert.equal(vol.length, 1)
  assert.equal(vol[0].tab, '力量体系')
  assert.equal(vol[0].name, '见习值守')

  const range = items.filter((x) => x.kind === 'range')
  assert.equal(range.length, 1)
  assert.equal(range[0].name, '值守人')
})

test('自检：从未引用只在有索引时报，索引空表也算「全都没用过」', () => {
  const terms = [{ id: 1, projectId: 1, name: '青云宗', type: '组织', definition: 'x', createdAt: t0, updatedAt: t0 }]
  const none = auditSettings({ ...empty(), terms, refs: {} })
  assert.equal(none.filter((x) => x.kind === 'unused').length, 0)

  const built = auditSettings({ ...empty(), terms, refs: { terms: new Map() } })
  assert.equal(built.filter((x) => x.kind === 'unused').length, 1)
})

test('自检：没标释放卷会报，标了不报；世界观按维度报', () => {
  const items = auditSettings({
    ...empty(),
    world: [
      { id: 9, projectId: 1, dimension: '地理', content: 'x', revealVolume: null, order: 1, createdAt: t0, updatedAt: t0 },
      { id: 10, projectId: 1, dimension: '规则', content: 'y', revealVolume: 1, order: 2, createdAt: t0, updatedAt: t0 },
    ],
  })
  const vol = items.filter((x) => x.kind === 'volume')
  assert.equal(vol.length, 1)
  assert.equal(vol[0].name, '地理')
  assert.equal(vol[0].tab, '世界观')
})

test('自检：约束缺能力词或禁区词就报，关掉的不报', () => {
  const items = auditSettings({
    ...empty(),
    constraints: [
      { id: 1, projectId: 1, label: '夜里不能用', abilityKeyword: '钟', forbidKeyword: '白天', note: '', enabled: true, createdAt: t0, updatedAt: t0 },
      { id: 2, projectId: 1, label: '缺禁区词', abilityKeyword: '钟', forbidKeyword: '', note: '', enabled: true, createdAt: t0, updatedAt: t0 },
      { id: 3, projectId: 1, label: '已关闭', abilityKeyword: '', forbidKeyword: '', note: '', enabled: false, createdAt: t0, updatedAt: t0 },
    ],
  })
  const cons = items.filter((x) => x.kind === 'constraint')
  assert.equal(cons.length, 1)
  assert.equal(cons[0].id, 2)
})

test('自检：势力既写盟友又写敌对 → 红', () => {
  const items = auditSettings({
    ...empty(),
    factions: [
      {
        id: 1,
        projectId: 1,
        name: '青云宗',
        type: '宗门',
        ideology: '',
        stance: '',
        allies: ['天音阁'],
        enemies: ['魔教', '天音阁'],
        note: '',
        revealVolume: 1,
        order: 1,
        createdAt: t0,
        updatedAt: t0,
      },
    ],
  })
  const f = items.filter((x) => x.kind === 'faction')
  assert.equal(f.length, 1)
  assert.equal(f[0].level, 'red')
  assert.match(f[0].detail, /天音阁/)
})

test('自检：数值没单位会报，有单位不报', () => {
  const items = auditSettings({
    ...empty(),
    numerics: [
      { id: 1, projectId: 1, name: '灵石', value: 100, unit: '', note: '', createdAt: t0, updatedAt: t0 },
      { id: 2, projectId: 1, name: '楼栋', value: 7, unit: '栋', note: '', createdAt: t0, updatedAt: t0 },
    ],
  })
  const u = items.filter((x) => x.kind === 'unit')
  assert.equal(u.length, 1)
  assert.equal(u[0].id, 1)
})

test('自检：标了不存在的卷才报；卷数未知时不猜', () => {
  const terms = [
    { id: 1, projectId: 1, name: '青云宗', type: '组织', definition: 'x', revealVolume: 2, createdAt: t0, updatedAt: t0 },
    { id: 2, projectId: 1, name: '玄铁矿', type: '物品', definition: 'x', revealVolume: 9, createdAt: t0, updatedAt: t0 },
  ]
  const withCount = auditSettings({ ...empty(), terms, volumeCount: 3 })
  const r = withCount.filter((x) => x.kind === 'range')
  assert.equal(r.length, 1)
  assert.equal(r[0].id, 2)

  const noCount = auditSettings({ ...empty(), terms })
  assert.equal(noCount.filter((x) => x.kind === 'range').length, 0)

  // 一卷都没建 = 还没分卷，不是标错卷：不许逐条报，否则整页全是黄条
  const zeroCount = auditSettings({ ...empty(), terms, volumeCount: 0 })
  assert.equal(zeroCount.filter((x) => x.kind === 'range').length, 0)
})

test('自检：计数与 key 唯一', () => {
  const input: AuditInput = {
    ...empty(),
    terms: [
      { id: 1, projectId: 1, name: '', type: '地名', definition: '', createdAt: t0, updatedAt: t0 },
      { id: 2, projectId: 1, name: '灵石', type: '物品', definition: '', createdAt: t0, updatedAt: t0 },
    ],
    refs: { terms: new Map() },
  }
  const items = auditSettings(input)
  const c = auditCounts(items)
  assert.equal(c.unnamed, 1)
  assert.equal(c.empty, 1)
  assert.equal(c.unused, 1, '没名字的那条不算「未引用」，没名字更严重')
  assert.equal(new Set(items.map((x) => x.key)).size, items.length, 'key 不重复')
  assert.equal(c.dimension, 0)
  assert.equal(c.late, 0)
})
