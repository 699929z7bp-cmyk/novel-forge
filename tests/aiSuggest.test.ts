import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { aiSuggestions } from '../src/lib/aiSuggest'

test('起步阶段：给方向补强，不出现正文改写', () => {
  const list = aiSuggestions({ dirDone: false, dirIssueCount: 2, hasText: false, chapterCount: 0 })
  assert.deepEqual(list.map((s) => s.kind), ['direction'])
  assert.equal(list[0].route, '/direction')
})

test('方向已定完且有正文：给正文改写，不再给方向补强', () => {
  const list = aiSuggestions({ dirDone: true, dirIssueCount: 0, hasText: true, chapterCount: 12 })
  assert.deepEqual(list.map((s) => s.kind), ['manuscript'])
  assert.equal(list[0].route, '/manuscript')
})

test('方向未完成且有正文：方向补强与正文改写齐全，顺序为方向 → 正文', () => {
  const list = aiSuggestions({ dirDone: false, dirIssueCount: 1, hasText: true, chapterCount: 8 })
  assert.deepEqual(list.map((s) => s.kind), ['direction', 'manuscript'])
  assert.ok(list.every((s) => s.label.length > 0 && s.desc.length > 0))
})

test('方向已定、大纲未起步：引导去补分卷卷纲', () => {
  const list = aiSuggestions({ dirDone: true, dirIssueCount: 0, hasText: false, chapterCount: 0, outlineStarted: false })
  assert.deepEqual(list.map((s) => s.kind), ['outline'])
  assert.equal(list[0].route, '/outline')
})

test('方向已定、大纲已起步：不再给卷纲建议', () => {
  const list = aiSuggestions({ dirDone: true, dirIssueCount: 0, hasText: false, chapterCount: 0, outlineStarted: true })
  assert.equal(list.some((s) => s.kind === 'outline'), false)
})