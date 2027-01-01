import test from 'node:test'
import assert from 'node:assert/strict'
import {
  channelsFor,
  factionTypesFor,
  hiddenGroupKeys,
  navGroupsFor,
  openProfile,
  pageVisible,
  profileOf,
  relationsFor,
  settingTabsFor,
  tabLabelOf,
  tagsFor,
  timelineTitleOf,
  worldDimsFor,
} from '../src/lib/genreProfile'
import { STAGES } from '../src/lib/stages'
import { settingStatus } from '../src/lib/settingStatus'

const tabsOf = (g: string, subs: string[] = []) => settingTabsFor(profileOf({ genreGroup: g, subGenres: subs })).map((t) => t.id)

test('没选题：一律全显示，不猜任何一类', () => {
  const p = openProfile()
  assert.equal(p.ready, false)
  assert.equal(tabsOf('').length, 7)
  assert.deepEqual(worldDimsFor(p), ['地理', '历史', '规则', '经济', '日常质感'])
  assert.equal(channelsFor(p).length, 5)
  // 默认关闭的页在没选题时也不该被打开：宁可不给入口，也别先给再收
  assert.equal(pageVisible(p, '/universe'), true) // ready=false 时一律可见
  assert.equal(p.shownPages.length, 0)
})

test('言情：金手指 / 力量体系两栏不出现，频道只剩女频', () => {
  const p = profileOf({ genreGroup: '言情', subGenres: ['现代言情'] })
  assert.deepEqual(tabsOf('言情', ['现代言情']), ['世界观', '名词表', '约束词典', '数值表'])
  assert.deepEqual(channelsFor(p).map((c) => c.value), ['女频付费', '女频免费', '短篇'])
  assert.equal(p.hiddenTabs.includes('金手指'), true)
  assert.equal(pageVisible(p, '/timeline'), false)
  assert.equal(timelineTitleOf(p), '时间线')
})

test('言情不推宗门，也不推灵气复苏：标签候选跟着题材收', () => {
  const tags = tagsFor(profileOf({ genreGroup: '言情', subGenres: ['现代言情'] }))
  assert.equal(tags.includes('宗门'), false)
  assert.equal(tags.includes('灵气复苏'), false)
  assert.equal(tags.includes('双强'), true)
})

test('古代言情保留「势力」栏：门第与派系正是它要写的东西', () => {
  assert.equal(tabsOf('言情', ['古代言情']).includes('势力'), true)
  assert.equal(profileOf({ genreGroup: '言情', subGenres: ['古代言情'] }).labels.faction, '门第与人情')
})

test('都市日常：力量体系 / 金手指 / 势力 / 年表全部不出现，世界观没有「历史」维度', () => {
  const p = profileOf({ genreGroup: '都市', subGenres: ['都市日常'] })
  assert.deepEqual(tabsOf('都市', ['都市日常']), ['世界观', '名词表', '约束词典', '数值表'])
  assert.deepEqual(worldDimsFor(p), ['地理', '规则', '经济', '日常质感'])
  assert.deepEqual(channelsFor(p).map((c) => c.value), ['男频付费', '男频免费', '短篇'])
  assert.equal(pageVisible(p, '/timeline'), false)
  // 现代都市不摆「宗门 / 教派」
  assert.equal(factionTypesFor(p).includes('宗门'), false)
  assert.equal(factionTypesFor(p).includes('组织'), true)
})

test('都市异能：子类把力量体系 / 金手指与事件年表要回来', () => {
  const p = profileOf({ genreGroup: '都市', subGenres: ['都市异能'] })
  assert.equal(tabsOf('都市', ['都市异能']).includes('金手指'), true)
  assert.equal(tabsOf('都市', ['都市异能']).includes('力量体系'), true)
  assert.equal(pageVisible(p, '/timeline'), true)
})

test('玄幻：七栏全在，频道只要男频，年表叫「架空年表」', () => {
  const p = profileOf({ genreGroup: '玄幻', subGenres: ['东方玄幻'] })
  assert.equal(tabsOf('玄幻', ['东方玄幻']).length, 7)
  assert.deepEqual(channelsFor(p).map((c) => c.value), ['男频付费', '男频免费', '短篇'])
  assert.equal(timelineTitleOf(p), '架空年表')
  // 大世界观题材才有「宇宙 / 系列」
  assert.equal(pageVisible(p, '/universe'), true)
  assert.equal(pageVisible(profileOf({ genreGroup: '言情', subGenres: ['现代言情'] }), '/universe'), false)
})

test('八步主线永远都在：题材只收「资料」组，不动主干编号', () => {
  for (const g of ['玄幻', '都市', '仙侠', '悬疑', '历史', '科幻', '游戏', '言情', '衍生']) {
    const groups = navGroupsFor(profileOf({ genreGroup: g, subGenres: [] }))
    const flow = groups.find((x) => x.label === '流程')
    assert.deepEqual(flow?.items, STAGES.map((s) => s.to), `${g} 的八步被动了`)
  }
})

test('栏目叫法按题材换：历史叫「朝堂与门阀」，游戏叫「等级体系」', () => {
  const hist = profileOf({ genreGroup: '历史', subGenres: [] })
  assert.equal(tabLabelOf(hist, '势力'), '朝堂与门阀')
  const game = profileOf({ genreGroup: '游戏', subGenres: [] })
  assert.equal(tabLabelOf(game, '力量体系'), '等级体系')
})

test('设定完成度的分母跟着栏目走：言情不比「金手指 0 条」', () => {
  const facts = {
    world: [],
    factions: [],
    goldenFingers: [],
    characters: [],
    tiers: [],
    terms: [],
    constraints: [],
    numerics: [],
  }
  const all = settingStatus(facts)
  assert.equal(all.total, 8)
  const love = profileOf({ genreGroup: '言情', subGenres: ['现代言情'] })
  const cut = settingStatus(facts, { dims: worldDimsFor(love), hideGroups: hiddenGroupKeys(love) })
  assert.equal(cut.total, 5) // 世界观 / 人物 / 名词表 / 约束词典 / 数值表
  assert.equal(cut.groups.some((g) => g.key === 'goldenFingers'), false)
  assert.equal(cut.groups.some((g) => g.key === 'power'), false)
})

test('世界观维度按题材算：都市缺的是三维，不是「缺：历史」', () => {
  const facts = {
    world: [{ dimension: '地理', content: '城西', revealVolume: 1 }],
    factions: [],
    goldenFingers: [],
    characters: [],
    tiers: [],
    terms: [],
    constraints: [],
    numerics: [],
  }
  const city = profileOf({ genreGroup: '都市', subGenres: ['都市日常'] })
  const s = settingStatus(facts, { dims: worldDimsFor(city), hideGroups: hiddenGroupKeys(city) })
  const world = s.groups.find((g) => g.key === 'world')!
  assert.equal(world.total, 3)
  assert.equal(world.done, 1)
  assert.equal(world.note.includes('历史'), false)
})

test('关系预设：现代都市没有「师徒」这一档，其余照旧', () => {
  assert.equal(relationsFor(profileOf({ genreGroup: '都市', subGenres: ['都市日常'] })).includes('师徒'), false)
  assert.equal(relationsFor(profileOf({ genreGroup: '玄幻', subGenres: [] })).includes('师徒'), true)
})
