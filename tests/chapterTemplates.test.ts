import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { CHAPTER_TEMPLATES, pickChapterTemplate } from '../src/lib/chapterTemplates'
import { HOOK_TYPES, PLEASURE_TYPES } from '../src/lib/options'

test('每套细纲模板引导与范例齐全，钩子 / 爽点是合法枚举', () => {
  for (const t of CHAPTER_TEMPLATES) {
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

test('pickChapterTemplate：按题材命中，匹配不到回退第一条', () => {
  assert.equal(pickChapterTemplate('悬疑', []).key, 'xuanyi')
  assert.equal(pickChapterTemplate('都市', []).key, 'dushi')
  assert.equal(pickChapterTemplate('', []).key, CHAPTER_TEMPLATES[0].key)
  assert.equal(pickChapterTemplate('科幻', ['末世']).key, CHAPTER_TEMPLATES[0].key)
})
