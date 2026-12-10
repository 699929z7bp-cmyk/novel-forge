import test from 'node:test'
import assert from 'node:assert/strict'
import { diffText, summarizeDiff } from '../src/lib/diff'

test('两版相同 → 全 same', () => {
  const rows = diffText('一段正文。\n\n二段正文。', '一段正文。\n\n二段正文。')
  assert.ok(rows.every((r) => r.op === 'same'))
})

test('删掉一段 → 标出 del', () => {
  const rows = diffText('甲段。\n\n乙段。', '甲段。')
  assert.ok(rows.some((r) => r.op === 'del' && r.text === '乙段。'))
  assert.equal(summarizeDiff(rows).removed, 1)
})

test('新加一段 → 标出 add', () => {
  const rows = diffText('甲段。', '甲段。\n\n新段。')
  assert.ok(rows.some((r) => r.op === 'add' && r.text === '新段。'))
  assert.equal(summarizeDiff(rows).added, 1)
})

test('改写一段 → 旧段 del、新段 add', () => {
  const rows = diffText('老句子。', '新句子。')
  assert.ok(rows.some((r) => r.op === 'del'))
  assert.ok(rows.some((r) => r.op === 'add'))
})