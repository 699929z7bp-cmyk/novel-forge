import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { VOLUME_TEMPLATES, pickTemplate } from '../src/lib/volumeTemplates'

test('每套模板四件事引导与范例都齐全，不留空', () => {
  for (const t of VOLUME_TEMPLATES) {
    assert.ok(t.label.length > 0)
    assert.ok(t.blurb.length > 0)
    for (const k of ['goal', 'conflict', 'climax', 'hook'] as const) {
      assert.ok(t.hints[k].length > 0, `${t.label} 缺 ${k} 引导`)
      assert.ok(t.example[k].length > 0, `${t.label} 范例缺 ${k}`)
    }
    assert.ok(t.example.title.length > 0)
  }
})

test('pickTemplate：按题材命中，匹配不到回退第一条', () => {
  assert.equal(pickTemplate('悬疑', []).key, 'xuanyi')
  assert.equal(pickTemplate('都市', []).key, 'dushi')
  assert.equal(pickTemplate('', []).key, VOLUME_TEMPLATES[0].key)
  assert.equal(pickTemplate('科幻', ['末世']).key, VOLUME_TEMPLATES[0].key)
})
