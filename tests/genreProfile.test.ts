import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { CHANNELS, GENRE_GROUPS, SUB_GENRES, TAG_POOL, WORLD_DIMENSIONS, FACTION_TYPES } from '../src/lib/options'
import { SETTING_TABS } from '../src/lib/settingTabs'
import { RELATION_TYPES } from '../src/lib/relations'
import {
  channelsFor,
  describeProfile,
  factionTypesFor,
  hiddenGroupKeys,
  hiddenTabNote,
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

const ALL_GENRES = Object.values(SUB_GENRES).flat()
const CH = CHANNELS.map((c) => c.value)

test('没选题：不猜任何一类，七栏 / 五维 / 八关系 / 全部标签全给', () => {
  const p = openProfile()
  assert.equal(p.ready, false)
  assert.equal(settingTabsFor(p).length, SETTING_TABS.length)
  assert.deepEqual(worldDimsFor(p), [...WORLD_DIMENSIONS])
  assert.deepEqual(relationsFor(p), [...RELATION_TYPES])
  assert.equal(tagsFor(p).length, TAG_POOL.length)
  assert.equal(hiddenTabNote(p), null)
  assert.equal(pageVisible(p, '/universe'), false, '没选题也不该冒出原作宇宙')
})

test('题材池 7 个、具体题材 34 个，键与池名一一对应', () => {
  assert.equal(GENRE_GROUPS.length, 7)
  for (const g of GENRE_GROUPS) assert.ok((SUB_GENRES[g] ?? []).length > 0, `${g} 没有具体题材`)
  assert.equal(ALL_GENRES.length, 34)
  assert.equal(new Set(ALL_GENRES).size, 34, '具体题材不该重名')
})

test('34 个题材 × 11 个频道 = 374 种组合全部能算，没有一种报错或掉成空栏', () => {
  for (const g of GENRE_GROUPS) {
    for (const sub of SUB_GENRES[g]) {
      for (const channel of CH) {
        const p = profileOf({ genreGroup: g, subGenres: [sub], channel })
        assert.equal(p.ready, true)
        assert.equal(p.channel, channel)
        const tabs = settingTabsFor(p)
        assert.ok(tabs.length >= 4 && tabs.length <= SETTING_TABS.length, `${g}/${sub}/${channel} 栏目数 ${tabs.length}`)
        assert.ok(worldDimsFor(p).length >= 3, `${g}/${sub}/${channel} 维度太少`)
        assert.ok(tagsFor(p).length > 0)
        assert.ok(factionTypesFor(p).length > 0)
      }
    }
  }
})

test('频道永远是 11 个：不因为题材变化而增减', () => {
  assert.equal(channelsFor().length, 11)
  for (const g of GENRE_GROUPS) {
    for (const sub of SUB_GENRES[g]) {
      assert.equal(channelsFor(profileOf({ genreGroup: g, subGenres: [sub] })).length, 11)
    }
  }
})

test('频道不决定题材：玄幻在女频、纯爱、严肃文学里都是同一套七栏', () => {
  const base = profileOf({ genreGroup: '幻想类', subGenres: ['玄幻'], channel: '男频' })
  for (const channel of CH) {
    const p = profileOf({ genreGroup: '幻想类', subGenres: ['玄幻'], channel })
    // 严肃 / 古典 / 少儿 / 同人 这几条频道会额外收栏，其余频道应与男频完全一致
    if (['严肃文学', '古典传统小说', '少儿 / 青少年文学（少年向）', '同人衍生小说'].includes(channel)) continue
    assert.deepEqual(settingTabsFor(p).map((t) => t.id), settingTabsFor(base).map((t) => t.id), `${channel} 的玄幻栏位变了`)
    assert.equal(timelineTitleOf(p), '架空年表', `${channel} 的年表叫法被频道改掉了`)
  }
})

test('现代都市：力量体系 / 金手指 / 历史维度 / 师徒关系都不在', () => {
  const p = profileOf({ genreGroup: '现实与时代类', subGenres: ['现代都市'], channel: '女频' })
  const ids = settingTabsFor(p).map((t) => t.id)
  assert.ok(!ids.includes('力量体系'))
  assert.ok(!ids.includes('金手指'))
  assert.ok(ids.includes('势力'), '势力栏要留着，只是改叫「组织与公司」')
  assert.equal(tabLabelOf(p, '势力'), '组织与公司')
  assert.deepEqual(worldDimsFor(p), WORLD_DIMENSIONS.filter((d) => d !== '历史'))
  assert.ok(!relationsFor(p).includes('师徒'))
  assert.equal(hiddenTabNote(p)?.includes('仍在'), true, '必须告诉作者数据没丢')
})

test('古言：留势力栏（门第与派系就是它要写的），年表叫纪年大事表', () => {
  const p = profileOf({ genreGroup: '历史、古风类', subGenres: ['古言/古代世俗'], channel: '女频' })
  const ids = settingTabsFor(p).map((t) => t.id)
  assert.ok(ids.includes('势力'))
  assert.equal(tabLabelOf(p, '势力'), '门第与人情')
  assert.equal(timelineTitleOf(p), '纪年大事表')
  assert.ok(!ids.includes('力量体系'))
})

test('本格推理不追「经济」维度，灵异也不追', () => {
  assert.ok(!worldDimsFor(profileOf({ genreGroup: '悬疑、推理、冒险类', subGenres: ['本格推理'] })).includes('经济'))
  assert.ok(!worldDimsFor(profileOf({ genreGroup: '幻想类', subGenres: ['灵异/志怪'] })).includes('经济'))
  assert.ok(worldDimsFor(profileOf({ genreGroup: '悬疑、推理、冒险类', subGenres: ['社会派推理'] })).includes('经济'))
})

test('叫法跟着题材走：科幻科技等级、军事军衔与装备、武侠武功境界', () => {
  assert.equal(tabLabelOf(profileOf({ genreGroup: '幻想类', subGenres: ['科幻'] }), '力量体系'), '科技等级')
  assert.equal(timelineTitleOf(profileOf({ genreGroup: '战争、军事、势力类', subGenres: ['军事'] })), '战事年表')
  assert.equal(tabLabelOf(profileOf({ genreGroup: '历史、古风类', subGenres: ['武侠'] }), '势力'), '门派与帮会')
  assert.equal(factionTypesFor(profileOf({ genreGroup: '历史、古风类', subGenres: ['武侠'] })).includes('组织'), false, '武侠里没有「组织」这种势力')
})

test('原作宇宙只对同人频道 / 穿书题材打开，其余一律不出现', () => {
  assert.equal(pageVisible(profileOf({ genreGroup: '幻想类', subGenres: ['玄幻'], channel: '同人衍生小说' }), '/universe'), true)
  assert.equal(pageVisible(profileOf({ genreGroup: '轻松治愈、特殊风格类', subGenres: ['穿书/穿游'], channel: '男频' }), '/universe'), true)
  assert.equal(pageVisible(profileOf({ genreGroup: '幻想类', subGenres: ['玄幻'], channel: '男频' }), '/universe'), false)
  assert.equal(pageVisible(openProfile(), '/universe'), false)
})

test('侧栏：按档案过滤后不出现空组；年表任何题材都在', () => {
  const p = profileOf({ genreGroup: '现实与时代类', subGenres: ['职场'], channel: '男频' })
  for (const g of navGroupsFor(p)) assert.ok(g.items.length > 0, `${g.label} 是空组却还留着`)
  assert.equal(pageVisible(p, '/timeline'), true)
})

test('设定完成度分母与栏目对齐：藏了两栏就不该还报 8 组', () => {
  const p = profileOf({ genreGroup: '现实与时代类', subGenres: ['现代都市'] })
  assert.deepEqual(hiddenGroupKeys(p).sort(), ['goldenFingers', 'power'])
  const g = profileOf({ genreGroup: '幻想类', subGenres: ['玄幻'] })
  assert.deepEqual(hiddenGroupKeys(g), [], '玄幻不该藏任何一组')
})

test('标签候选永远落在 TAG_POOL 里，现实题材不推宗门与灵气复苏', () => {
  const tags = new Set(TAG_POOL as readonly string[])
  for (const g of GENRE_GROUPS) {
    for (const sub of SUB_GENRES[g]) {
      for (const t of tagsFor(profileOf({ genreGroup: g, subGenres: [sub] }))) assert.ok(tags.has(t), `${sub} 推了池外的标签「${t}」`)
    }
  }
  const urban = tagsFor(profileOf({ genreGroup: '现实与时代类', subGenres: ['现代都市'] }))
  for (const bad of ['宗门', '灵气复苏', '苟道', '长生']) assert.ok(!urban.includes(bad), `都市推了「${bad}」`)
  const xh = tagsFor(profileOf({ genreGroup: '幻想类', subGenres: ['玄幻'] }))
  assert.ok(xh.includes('宗门') && xh.includes('灵气复苏'))
})

test('无 CP 频道不摆「暗恋」，其余关系照旧', () => {
  const p = profileOf({ genreGroup: '现实与时代类', subGenres: ['职场'], channel: '无CP' })
  assert.ok(!relationsFor(p).includes('暗恋'))
  assert.ok(relationsFor(p).includes('盟友'))
})

test('严肃文学 / 古典传统小说 / 少儿向：不看力量体系与金手指', () => {
  for (const channel of ['严肃文学', '古典传统小说', '少儿 / 青少年文学（少年向）']) {
    const ids = settingTabsFor(profileOf({ genreGroup: '幻想类', subGenres: ['玄幻'], channel })).map((t) => t.id)
    assert.ok(!ids.includes('力量体系'), `${channel} 还留着力量体系`)
    assert.ok(!ids.includes('金手指'), `${channel} 还留着金手指`)
  }
})

test('势力类型永远取自 FACTION_TYPES，不自造枚举', () => {
  const allowed = new Set(FACTION_TYPES as readonly string[])
  for (const g of GENRE_GROUPS) {
    for (const sub of SUB_GENRES[g]) {
      for (const t of factionTypesFor(profileOf({ genreGroup: g, subGenres: [sub] }))) {
        assert.ok(allowed.has(t), `${sub} 的势力类型「${t}」不在 FACTION_TYPES`)
      }
    }
  }
})

test('同一份输入算两次结果一致（纯函数，不读库、不改库）', () => {
  const input = { genreGroup: '历史、古风类', subGenres: ['历史架空', '权谋'], channel: '男频' }
  assert.deepEqual(profileOf(input), profileOf({ ...input }))
})

test('标签候选题材优先：频道不覆盖题材给的标签（P1-2）', () => {
  const p = profileOf({ genreGroup: '悬疑、推理、冒险类', subGenres: ['悬疑'], channel: '男频' })
  const tags = tagsFor(p)
  for (const t of ['灵异', '规则怪谈', '无CP', '幕后黑手']) {
    assert.ok(tags.includes(t), `悬疑 × 男频 少了题材标签「${t}」`)
  }
  for (const t of ['系统', '无敌']) {
    assert.ok(!tags.includes(t), `悬疑 × 男频 不该推频道套路「${t}」`)
  }
  // 题材一个字都没给时，频道兜底仍然有效
  const solo = profileOf({ channel: '女频' })
  assert.ok(tagsFor(solo).includes('先婚后爱'), '没选题时频道标签仍要兜底')
})

test('describeProfile 把题材、频道、叫法都摊开（给文档与排查用）', () => {
  const s = describeProfile(profileOf({ genreGroup: '幻想类', subGenres: ['科幻'], channel: '女频' }))
  assert.ok(s.includes('科幻'))
  assert.ok(s.includes('女频'))
  assert.ok(s.includes('科技等级'))
})