/**
 * 设定自检 12 类：每类至少一条「该报」+ 一条「不该报」（C6）。
 *
 * 为什么反例比正例重要：自检的价值不在「能挑出错」，而在「不冤枉人」。
 * 一个把「故意这么写」报成错误的自检，作者用两天就会整个关掉。
 * 所以每条都配一个「看起来像问题、其实不是」的样本。
 */
import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { auditSettings, auditCounts } from '../src/lib/settingAudit'
import type { AuditInput } from '../src/lib/settingAudit'

const row = <T extends object>(over: T) => ({
  projectId: 1,
  createdAt: 0,
  updatedAt: 0,
  ...over,
})

const emptyInput = (over: Partial<AuditInput> = {}): AuditInput => ({
  terms: [],
  factions: [],
  goldenFingers: [],
  characters: [],
  numerics: [],
  world: [],
  constraints: [],
  refs: {},
  ...over,
})

const kinds = (input: AuditInput) => auditSettings(input).map((i) => i.kind)

test('audit：空库一条都不报（空不等于错）', () => {
  const items = auditSettings(emptyInput())
  assert.equal(items.length, 0)
})

test('audit：14 类都有中文名，计数口径按类型分开', () => {
  const counts = auditCounts([
    { key: 'a', kind: 'unnamed', level: 'red', table: 'terms', id: 1, name: '', detail: '', tab: '名词表' },
    { key: 'b', kind: 'unused', level: 'yellow', table: 'terms', id: 2, name: '', detail: '', tab: '名词表' },
  ])
  assert.equal(counts.unnamed, 1)
  assert.equal(counts.unused, 1)
  assert.equal(counts.alias, 0)
  assert.equal(counts.dupname, 0)
  assert.equal(counts.ghost, 0)
  assert.equal(Object.keys(counts).length, 14)
})

/* 1. 没名字 */
test('没名字：空名字报红，有名字不报', () => {
  const bad = emptyInput({ terms: [row({ id: 1, name: '  ', type: '地名', definition: 'x' })] as never })
  assert.ok(kinds(bad).includes('unnamed'))
  const ok = emptyInput({ terms: [row({ id: 2, name: '临江新村', type: '地名', definition: '小区' })] as never })
  assert.ok(!kinds(ok).includes('unnamed'))
})

/* 2. 缺定义 */
test('缺定义：名词有名字没解释要报；填了定义不报；势力没定义不算（它没这个字段）', () => {
  const bad = emptyInput({ terms: [row({ id: 1, name: '玄铁令', type: '道具', definition: '' })] as never })
  assert.ok(kinds(bad).includes('empty'))
  const ok = emptyInput({ terms: [row({ id: 2, name: '玄铁令', type: '道具', definition: '半块铁牌' })] as never })
  assert.ok(!kinds(ok).includes('empty'))
  const faction = emptyInput({
    factions: [row({ id: 3, name: '听雪楼', type: '门派', ideology: '', stance: '', allies: [], enemies: [], note: '', revealVolume: 1, order: 1 })] as never,
  })
  assert.ok(!kinds(faction).includes('empty'), '势力没有 definition 字段，不能拿名词的口径去报')
})

/* 3. 别名冲突 */
test('别名冲突：两个条目共用一个别名要报；同一条目自己重复不算冲突', () => {
  const bad = emptyInput({
    terms: [row({ id: 1, name: '临江新村', type: '地名', definition: 'a', aliases: ['新村'] })] as never,
    characters: [row({ id: 2, name: '新村', aliases: ['新村'] })] as never,
  })
  assert.ok(kinds(bad).includes('alias'))
  const same = emptyInput({
    terms: [row({ id: 3, name: '临江新村', type: '地名', definition: 'a', aliases: ['新村', '新村'] })] as never,
  })
  assert.ok(!kinds(same).includes('alias'))
})

test('名称冲突：正名当别人的别名也要报（只收别名会漏掉一半）', () => {
  const hit = emptyInput({
    terms: [row({ id: 1, name: '听雪楼', type: '组织', definition: 'a' })] as never,
    characters: [row({ id: 2, name: '沈砚', aliases: ['听雪楼'] })] as never,
  })
  assert.ok(kinds(hit).includes('alias'))
  // 同一条目自己「正名 + 别名」重复，不算冲突
  const self = emptyInput({
    terms: [row({ id: 3, name: '听雪楼', type: '组织', definition: 'a', aliases: ['听雪楼'] })] as never,
  })
  assert.ok(!kinds(self).includes('alias'))
})

/* 3c. 跨表重名 */
test('跨表重名：名词表和人物谱系同名要报；跨表正名不重复报名称冲突', () => {
  const dup = emptyInput({
    terms: [row({ id: 1, name: '李剑', type: '人物', definition: 'a' })] as never,
    characters: [row({ id: 2, name: '李剑' })] as never,
  })
  const items = auditSettings(dup)
  assert.ok(items.some((i) => i.kind === 'dupname'))
  assert.ok(!items.some((i) => i.kind === 'alias'), '跨表正名只报 dupname，不重复报 alias')
  // 同表重名不是「跨表」，交给 alias
  const sameTable = emptyInput({
    terms: [
      row({ id: 3, name: '李剑', type: '人物', definition: 'a' }),
      row({ id: 4, name: '李剑', type: '人物', definition: 'b' }),
    ] as never,
  })
  const st = auditSettings(sameTable)
  assert.ok(!st.some((i) => i.kind === 'dupname'))
  assert.ok(st.some((i) => i.kind === 'alias'))
  // 金手指能力名和名词同名也算
  const gf = emptyInput({
    terms: [row({ id: 5, name: '夜班表', type: '道具', definition: 'a' })] as never,
    goldenFingers: [row({ id: 6, name: '夜班表', ability: 'x' })] as never,
  })
  assert.ok(auditSettings(gf).some((i) => i.kind === 'dupname'))
})

/* 4. 维度重复 */
test('维度重复：同一维两条报红；不同维各一条不报', () => {
  const bad = emptyInput({
    world: [
      row({ id: 1, dimension: '地理', content: 'a', revealVolume: 1, order: 1 }),
      row({ id: 2, dimension: '地理', content: 'b', revealVolume: 1, order: 2 }),
    ] as never,
  })
  assert.ok(kinds(bad).includes('dimension'))
  const ok = emptyInput({
    world: [
      row({ id: 3, dimension: '地理', content: 'a', revealVolume: 1, order: 1 }),
      row({ id: 4, dimension: '历史', content: 'b', revealVolume: 1, order: 2 }),
    ] as never,
  })
  assert.ok(!kinds(ok).includes('dimension'))
})

/* 5. 出现太晚 */
test('金手指太晚：没有正文时不判；有 20 章、第 6 章才用要报；第 1 章用不报', () => {
  const gf = (id: number, awakeningChapter: number | null) =>
    row({ id, name: '破钟', ability: '', boundary: '', cost: '', growthPath: '', failCondition: '', counter: '', revealVolume: 1, awakeningChapter }) as never

  assert.ok(!kinds(emptyInput({ goldenFingers: [gf(1, null)], chapterCount: 0 })).includes('late'), '一章没写时不能催作者标第几章')
  assert.ok(kinds(emptyInput({ goldenFingers: [gf(2, null)], chapterCount: 20 })).includes('late'))
  assert.ok(kinds(emptyInput({ goldenFingers: [gf(3, 6)], chapterCount: 20 })).includes('late'))
  assert.ok(!kinds(emptyInput({ goldenFingers: [gf(4, 1)], chapterCount: 20 })).includes('late'))
  assert.ok(!kinds(emptyInput({ goldenFingers: [gf(5, 3)], chapterCount: 20 })).includes('late'), '3 章内算早')
})

/* 5b. 标了不存在的章 */
test('出现太晚：章号超过全书章数要报红（标了不存在的章）', () => {
  const gf = (id: number, awakeningChapter: number) =>
    row({ id, name: '破钟', ability: '', boundary: '', cost: '', growthPath: '', failCondition: '', counter: '', revealVolume: 1, awakeningChapter }) as never
  const over = auditSettings(emptyInput({ chapterCount: 5, goldenFingers: [gf(1, 30)] })).filter((i) => i.kind === 'late')
  assert.equal(over.length, 1)
  assert.equal(over[0].level, 'red')
  assert.match(over[0].detail, /只有 5 章/)
  // 刚好等于全书章数不算「不存在的章」：只剩「太晚」这条黄提示，不是红
  const edge = auditSettings(emptyInput({ chapterCount: 5, goldenFingers: [gf(2, 5)] })).filter((i) => i.kind === 'late')
  assert.equal(edge.length, 1)
  assert.equal(edge[0].level, 'yellow')
})

/* 6. 从未引用 */
test('从未引用：索引没建好（null）不报；建好了且没出现过才报；出现过不报', () => {
  const terms = [row({ id: 1, name: '玄铁令', type: '道具', definition: 'a', revealVolume: 1 })] as never
  assert.ok(!kinds(emptyInput({ terms, refs: { terms: null } })).includes('unused'), '索引没建时不能把整栏标成未引用')
  assert.ok(kinds(emptyInput({ terms, refs: { terms: new Map() } })).includes('unused'))
  assert.ok(!kinds(emptyInput({ terms, refs: { terms: new Map([[1, { count: 3, chapters: [1, 2, 3] } as never]]) } })).includes('unused'))
})

/* 7. 没标释放卷 */
test('没标释放卷：null 要报；标了 0 也算标了（0 是「开篇之前」的合法值，由卷次校验单独管）', () => {
  const unmarked = emptyInput({ terms: [row({ id: 1, name: '玄铁令', type: '道具', definition: 'a', revealVolume: null })] as never })
  assert.ok(kinds(unmarked).includes('volume'))
  const marked = emptyInput({ terms: [row({ id: 2, name: '玄铁令', type: '道具', definition: 'a', revealVolume: 0 })] as never })
  assert.ok(!kinds(marked).includes('volume'))
})

/* 8. 约束没生效 */
test('约束没生效：关键词缺一个要报；停用的不报（它本来就不参与）；两个都有不报', () => {
  const c = (id: number, ability: string, forbid: string, enabled = true) =>
    row({ id, label: '飞', abilityKeyword: ability, forbidKeyword: forbid, note: '', enabled }) as never
  assert.ok(kinds(emptyInput({ constraints: [c(1, '飞', '')] })).includes('constraint'))
  assert.ok(!kinds(emptyInput({ constraints: [c(2, '飞', '', false)] })).includes('constraint'))
  assert.ok(!kinds(emptyInput({ constraints: [c(3, '飞', '白天')] })).includes('constraint'))
})

/* 9. 势力关系矛盾 */
test('势力矛盾：同一名字既盟友又敌对要报红；只在一侧不报', () => {
  const f = (id: number, allies: string[], enemies: string[]) =>
    row({ id, name: '听雪楼', type: '门派', ideology: '', stance: '', allies, enemies, note: '', revealVolume: 1, order: 1 }) as never
  assert.ok(kinds(emptyInput({ factions: [f(1, ['朝天阙'], ['朝天阙'])] })).includes('faction'))
  assert.ok(!kinds(emptyInput({ factions: [f(2, ['听雪楼'], ['朝天阙'])] })).includes('faction'))
})


/* 9b. 关系指向不存在的势力（U-1） */
test('关系里写了不存在的势力：报 ghost，不混进「既盟友又敌对」', () => {
  const f = (id: number, name: string, allies: string[], enemies: string[]) =>
    row({ id, name, type: '门派', ideology: '', stance: '', allies, enemies, note: '', revealVolume: 1, order: 1 }) as never

  const items = auditSettings(emptyInput({ factions: [f(1, '听雪楼', ['幽灵宗'], [])] }))
  const ghosts = items.filter((i) => i.kind === 'ghost')
  assert.equal(ghosts.length, 1)
  assert.match(ghosts[0].detail, /幽灵宗/)
  assert.equal(items.filter((i) => i.kind === 'faction').length, 0, '两件事分开报，不互相顶掉')

  // 引用的势力真的在表里：不报
  const ok = auditSettings(emptyInput({ factions: [f(1, '听雪楼', ['朝天阙'], []), f(2, '朝天阙', [], [])] }))
  assert.equal(ok.filter((i) => i.kind === 'ghost').length, 0)

  // 写自己不算「指向不存在的势力」
  const self = auditSettings(emptyInput({ factions: [f(1, '听雪楼', ['听雪楼'], [])] }))
  assert.equal(self.filter((i) => i.kind === 'ghost').length, 0)
})

/* 10. 数值没单位 */
test('数值没单位：空单位要报；有名无值不报（那是另一个口径 numericMissingValue）', () => {
  const n = (id: number, name: string, value: number, unit: string) =>
    row({ id, name, value, unit, note: '' }) as never
  assert.ok(kinds(emptyInput({ numerics: [n(1, '楼栋', 7, '')] })).includes('unit'))
  assert.ok(!kinds(emptyInput({ numerics: [n(2, '楼栋', 7, '栋')] })).includes('unit'))
  assert.ok(!kinds(emptyInput({ numerics: [n(3, '', Number.NaN, '')] })).includes('unit'))
})

/* 11. 标了不存在的卷 */
test('标了不存在的卷：全书 3 卷却标第 9 卷要报；没分卷（0 卷）时不报', () => {
  const t = (id: number, v: number | null) => row({ id, name: '玄铁令', type: '道具', definition: 'a', revealVolume: v }) as never
  assert.ok(kinds(emptyInput({ terms: [t(1, 9)], volumeCount: 3 })).includes('range'))
  assert.ok(!kinds(emptyInput({ terms: [t(2, 2)], volumeCount: 3 })).includes('range'))
  assert.ok(!kinds(emptyInput({ terms: [t(3, 9)], volumeCount: 0 })).includes('range'), '还没分卷时不能报错卷')
})

/* 12. 体系没接金手指 */
test('体系没接金手指：有等级表但关系空着要报；关系写了不报；没有等级表不报', () => {
  assert.ok(kinds(emptyInput({ tiers: [{ name: '炼气' }, { name: '筑基' }] })).includes('relation'))
  assert.ok(
    !kinds(emptyInput({ tiers: [{ name: '炼气' }, { name: '筑基' }], powerRelation: '金手指在体系内加速' })).includes('relation'),
  )
  assert.ok(!kinds(emptyInput({ powerRelation: '' })).includes('relation'))
})

/* 组合：一次输入里多类同时命中，且 key 稳定可去重 */
test('同时命中多类时按类型计数正确，key 不重复', () => {
  const input = emptyInput({
    terms: [row({ id: 1, name: '', type: '道具', definition: '', revealVolume: null })] as never,
    numerics: [row({ id: 2, name: '楼栋', value: 7, unit: '', note: '' })] as never,
    constraints: [row({ id: 3, label: '飞', abilityKeyword: '飞', forbidKeyword: '', note: '', enabled: true })] as never,
  })
  const items = auditSettings(input)
  const counts = auditCounts(items)
  assert.equal(counts.unnamed, 1)
  assert.equal(counts.unit, 1)
  assert.equal(counts.constraint, 1)
  assert.equal(counts.volume >= 1, true, '空名字的名词也标了卷，仍按条报')
  assert.equal(new Set(items.map((i) => i.key)).size, items.length, 'key 必须唯一，否则「本页忽略」会连带吞掉别的条')
})
