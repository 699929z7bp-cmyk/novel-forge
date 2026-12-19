import test from 'node:test'
import assert from 'node:assert/strict'
import { diffText, diffTwoVersions, summarizeDiff } from '../src/lib/diff'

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
test('任选两版：按时间自动定向，旧版在前新版在后', () => {
  const old = { id: 2, at: 1000, content: '甲。\n乙。' }
  const fresh = { id: 1, at: 2000, content: '甲。\n丙。' }
  // 故意把新版放第一个参数，函数应自己按 at 排正
  const r = diffTwoVersions(fresh, old)
  assert.equal(r.older.id, 2)
  assert.equal(r.newer.id, 1)
  assert.ok(r.rows.some((x) => x.op === 'del' && x.text === '乙。'))
  assert.ok(r.rows.some((x) => x.op === 'add' && x.text === '丙。'))
})

test('任选两版：同一毫秒用 id 兜底，结果稳定', () => {
  const a = { id: 5, at: 1000, content: '旧段。' }
  const b = { id: 9, at: 1000, content: '新段。' }
  const r1 = diffTwoVersions(a, b)
  const r2 = diffTwoVersions(b, a)
  assert.equal(r1.older.id, 5)
  assert.equal(r2.older.id, 5, '换参数顺序结果也一样')
  assert.deepEqual(r1.rows, r2.rows)
})
