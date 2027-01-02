import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { CHANNELS } from '../src/lib/options'
import { CHANNEL_RULES, profileOf } from '../src/lib/genreProfile'

/**
 * 频道规则表的键必须与 CHANNELS.value 逐字一致。
 *
 * 这一条以前没人钉：`无CP` 与 `无 CP` 差一个空格，查表就是 undefined，
 * 规则静默失效——勾了「无 CP」的书照样出现「暗恋」关系、标签里也没有「无CP」。
 * 界面上看不出任何报错，只能靠人肉对两张表。现在让测试对。
 */
test('CHANNEL_RULES 覆盖 CHANNELS 全部 11 个值（逐字一致，含空格与全角括号）', () => {
  const values = CHANNELS.map((c) => c.value)
  assert.equal(values.length, 11, '频道数变了就同步这张清单')

  for (const v of values) {
    assert.ok(
      Object.prototype.hasOwnProperty.call(CHANNEL_RULES, v),
      `CHANNEL_RULES 缺频道「${v}」——键必须与 options.ts 的 value 逐字一致`,
    )
  }

  // 反向也要查：写错空格时通常是「两边各多一个」，只查一个方向会漏
  const extra = Object.keys(CHANNEL_RULES).filter((k) => !values.includes(k))
  assert.deepEqual(extra, [], '规则表里有界面上不存在的频道，多半是空格/括号没对齐')
})

test('无 CP 的规则真的生效：藏「暗恋」；对照频道不藏', () => {
  const no = profileOf({ genreGroup: '现实与时代类', subGenres: ['职场'], channel: '无 CP' })
  assert.ok(no.hiddenRelations.includes('暗恋'), '无 CP 应当隐藏「暗恋」')
  const male = profileOf({ genreGroup: '现实与时代类', subGenres: ['职场'], channel: '男频' })
  assert.ok(!male.hiddenRelations.includes('暗恋'), '男频不该藏「暗恋」——查表确实是按频道分开的')
})

test('每个频道都真的查到规则，不会静默退化成「全给」', () => {
  // 查不到规则的频道会退回 openProfile（一个都不藏），所以先用「一定会留下痕迹」的项证明查到了：
  // 现在频道一个栏都不收（2027-01-02 改），痕迹落在标签候选与叫法上。
  const serious = profileOf({ genreGroup: '幻想类', subGenres: ['玄幻'], channel: '严肃文学' })
  assert.ok(!serious.hiddenTabs.includes('力量体系'), '严肃文学不许收玄幻的力量体系（频道不夺题材模块）')
  assert.ok(serious.tags.length > 0, '严肃文学应当查得到标签规则')
  const male = profileOf({ genreGroup: '幻想类', subGenres: ['玄幻'], channel: '男频' })
  assert.ok(!male.hiddenTabs.includes('力量体系'), '男频不该藏「力量体系」')
  // 同人衍生：时间线改叫「原作年表」（系列页现在与题材无关，不再靠频道打开）
  const fanfic = profileOf({ genreGroup: '幻想类', subGenres: ['玄幻'], channel: '同人衍生小说' })
  assert.equal(fanfic.labels.timeline, '原作年表', '同人衍生的年表应当叫「原作年表」')
  // 轻小说只改力量栏的叫法，不夺栏
  const light = profileOf({ genreGroup: '幻想类', subGenres: ['玄幻'], channel: '轻小说' })
  assert.equal(light.labels.power, '设定等级', '轻小说的力量栏应当叫「设定等级」')
  assert.ok(!light.hiddenTabs.includes('力量体系'), '轻小说不许收力量体系')
})
