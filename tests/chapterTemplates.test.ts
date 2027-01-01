import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { CHAPTER_TEMPLATES, GENERAL_TEMPLATE, pickChapterTemplate } from '../src/lib/chapterTemplates'
import { HOOK_TYPES, PLEASURE_TYPES } from '../src/lib/options'

test('每套细纲模板引导与范例齐全，钩子 / 爽点是合法枚举', () => {
  for (const t of [...CHAPTER_TEMPLATES, GENERAL_TEMPLATE]) {
    assert.ok(t.label.length > 0)
    assert.ok(t.blurb.length > 0)
    for (const k of ['goal', 'conflict', 'hook', 'pleasure'] as const) {
      assert.ok(t.hints[k].length > 0, `${t.label} 缺 ${k} 引导`)
    }
    assert.ok(t.example.title.length > 0)
    assert.ok(t.example.goal.length > 0)
    assert.ok(t.example.conflict.length > 0)
    assert.ok(
      (HOOK_TYPES as readonly string[]).includes(t.example.hookType),
      `${t.label} 范例钩子「${t.example.hookType}」不在枚举`,
    )
    assert.ok(
      (PLEASURE_TYPES as readonly string[]).includes(t.example.pleasureType),
      `${t.label} 范例爽点「${t.example.pleasureType}」不在枚举`,
    )
  }
})

test('每套题材模板都写清服务哪个大类，且不重复', () => {
  const seen = new Set<string>()
  for (const t of CHAPTER_TEMPLATES) {
    assert.ok(t.groups.length > 0, `${t.label} 没写服务哪个大类`)
    for (const g of t.groups) {
      assert.ok(!seen.has(g), `大类「${g}」被两套模板同时认领`)
      seen.add(g)
    }
  }
  assert.deepEqual(GENERAL_TEMPLATE.groups, [])
})

test('pickChapterTemplate：九大类各自命中自己的范例，不再一律掉进玄幻', () => {
  assert.equal(pickChapterTemplate('玄幻', []).key, 'xuanhuan')
  assert.equal(pickChapterTemplate('仙侠', []).key, 'xuanhuan')
  assert.equal(pickChapterTemplate('都市', []).key, 'dushi')
  assert.equal(pickChapterTemplate('悬疑', []).key, 'xuanyi')
  assert.equal(pickChapterTemplate('言情', []).key, 'yanqing')
  assert.equal(pickChapterTemplate('历史', []).key, 'lishi')
  assert.equal(pickChapterTemplate('科幻', []).key, 'kehuan')
  assert.equal(pickChapterTemplate('游戏', []).key, 'youxi')
  assert.equal(pickChapterTemplate('衍生', []).key, 'yansheng')
})

test('pickChapterTemplate：没选题 / 认不出的大类给中性通用，不借玄幻的场子', () => {
  assert.equal(pickChapterTemplate('', []).key, 'general')
  assert.equal(pickChapterTemplate('某个没登记的大类', []).key, 'general')
  assert.equal(pickChapterTemplate(undefined, []).key, 'general')
})

test('pickChapterTemplate：大类缺失时按子类名兜底', () => {
  assert.equal(pickChapterTemplate('', ['古代言情']).key, 'yanqing')
  assert.equal(pickChapterTemplate('', ['王朝争霸']).key, 'general')
})

test('通用范例里没有任何题材专属名词（否则等于把玄幻的场子搬给所有人）', () => {
  const body = [GENERAL_TEMPLATE.blurb, ...Object.values(GENERAL_TEMPLATE.hints), ...Object.values(GENERAL_TEMPLATE.example)].join(' ')
  for (const word of ['宗门', '境界', '丹药', '灵气', '修为', '秘境', '修仙', '王朝', '星际', '副本']) {
    assert.ok(!body.includes(word), `通用范例里出现了题材专属词「${word}」`)
  }
})
