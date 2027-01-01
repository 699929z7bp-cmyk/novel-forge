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

test('pickChapterTemplate：各具体题材命中自己的范例，不再一律掉进玄幻', () => {
  assert.equal(pickChapterTemplate('幻想类', ['玄幻']).key, 'xuanhuan')
  assert.equal(pickChapterTemplate('现实与时代类', ['现代都市']).key, 'dushi')
  assert.equal(pickChapterTemplate('悬疑、推理、冒险类', ['本格推理']).key, 'xuanyi')
  assert.equal(pickChapterTemplate('历史、古风类', ['古言/古代世俗']).key, 'yanqing')
  assert.equal(pickChapterTemplate('历史、古风类', ['历史架空']).key, 'lishi')
  assert.equal(pickChapterTemplate('幻想类', ['科幻']).key, 'kehuan')
  assert.equal(pickChapterTemplate('竞技、成长、游戏类', ['游戏']).key, 'youxi')
  assert.equal(pickChapterTemplate('轻松治愈、特殊风格类', ['穿书/穿游']).key, 'yansheng')
  assert.equal(pickChapterTemplate('历史、古风类', ['武侠']).key, 'wuxia')
  assert.equal(pickChapterTemplate('战争、军事、势力类', ['军事']).key, 'junshi')
  assert.equal(pickChapterTemplate('轻松治愈、特殊风格类', ['种田']).key, 'richang')
})

test('pickChapterTemplate：题材池兜底，不与别的池串味', () => {
  assert.equal(pickChapterTemplate('幻想类', []).key, 'xuanhuan')
  assert.equal(pickChapterTemplate('现实与时代类', []).key, 'dushi')
  assert.equal(pickChapterTemplate('战争、军事、势力类', []).key, 'junshi')
})

test('pickChapterTemplate：没选题 / 认不出的题材给中性通用，不借玄幻的场子', () => {
  assert.equal(pickChapterTemplate('', []).key, 'general')
  assert.equal(pickChapterTemplate('某个没登记的题材池', []).key, 'general')
  assert.equal(pickChapterTemplate(undefined, []).key, 'general')
})

test('pickChapterTemplate：只给子类、没有题材池时也能命中', () => {
  assert.equal(pickChapterTemplate('', ['玄幻']).key, 'xuanhuan')
  assert.equal(pickChapterTemplate('', ['某个没登记的题材']).key, 'general')
})

test('通用范例里没有任何题材专属名词（否则等于把玄幻的场子搬给所有人）', () => {
  const body = [GENERAL_TEMPLATE.blurb, ...Object.values(GENERAL_TEMPLATE.hints), ...Object.values(GENERAL_TEMPLATE.example)].join(' ')
  for (const word of ['宗门', '境界', '丹药', '灵气', '修为', '秘境', '修仙', '王朝', '星际', '副本']) {
    assert.ok(!body.includes(word), `通用范例里出现了题材专属词「${word}」`)
  }
})
