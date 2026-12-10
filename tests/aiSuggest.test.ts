import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { aiSuggestions } from '../src/lib/aiSuggest'

test('起步阶段：给差异化备选与方向补强，不出现正文改写', () => {
  const list = aiSuggestions({ dirDone: false, dirIssueCount: 2, hasText: false, chapterCount: 0 })
  assert.deepEqual(list.map((s) => s.kind), ['verify', 'direction'])
  assert.equal(list[0].route, '/verify')
  assert.equal(list[1].route, '/direction')
})

test('方向已定完且有正文：给备选与正文改写，不再给方向补强', () => {
  const list = aiSuggestions({ dirDone: true, dirIssueCount: 0, hasText: true, chapterCount: 12 })
  assert.deepEqual(list.map((s) => s.kind), ['verify', 'manuscript'])
  assert.equal(list[1].route, '/manuscript')
})

test('方向未完成且有正文：三个场景齐全，顺序为验证 → 方向 → 正文', () => {
  const list = aiSuggestions({ dirDone: false, dirIssueCount: 1, hasText: true, chapterCount: 8 })
  assert.deepEqual(list.map((s) => s.kind), ['verify', 'direction', 'manuscript'])
  assert.ok(list.every((s) => s.label.length > 0 && s.desc.length > 0))
})
