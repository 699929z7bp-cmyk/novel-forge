import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildBatchPatch, EMPTY_BATCH_FORM } from '../src/lib/chapterBatch'

test('空表单：没有任何字段需要改，patch 为空', () => {
  const patch = buildBatchPatch(EMPTY_BATCH_FORM, 3000)
  assert.deepEqual(patch, {})
  assert.equal(Object.keys(patch).length, 0)
})

test('keep 的列不进 patch：只改钩子', () => {
  const patch = buildBatchPatch(
    { hook: '悬念', pleasure: 'keep', status: 'keep', wordTarget: '' },
    3000,
  )
  assert.equal(patch.hookType, '悬念')
  assert.equal(patch.pleasureType, undefined)
  assert.equal(patch.status, undefined)
  assert.equal(patch.wordTarget, undefined)
})

test('爽点选清空：patch 成空串', () => {
  const patch = buildBatchPatch(
    { hook: 'keep', pleasure: '', status: 'keep', wordTarget: '' },
    3000,
  )
  assert.equal(patch.pleasureType, '')
})

test('状态改定稿：patch.status = done', () => {
  const patch = buildBatchPatch(
    { hook: 'keep', pleasure: 'keep', status: 'done', wordTarget: '' },
    3000,
  )
  assert.equal(patch.status, 'done')
})

test('目标字数留空：不进 patch；正整数保留，脏值回兜底', () => {
  const empty = buildBatchPatch(
    { hook: 'keep', pleasure: 'keep', status: 'keep', wordTarget: '   ' },
    3000,
  )
  assert.equal(empty.wordTarget, undefined)

  const ok = buildBatchPatch(
    { hook: 'keep', pleasure: 'keep', status: 'keep', wordTarget: '2000' },
    3000,
  )
  assert.equal(ok.wordTarget, 2000)

  const dirty = buildBatchPatch(
    { hook: 'keep', pleasure: 'keep', status: 'keep', wordTarget: '-100' },
    3000,
  )
  assert.equal(dirty.wordTarget, 3000)
})

test('多字段组合：钩子 + 爽点 + 状态 + 字数一起进 patch', () => {
  const patch = buildBatchPatch(
    { hook: '反转', pleasure: '升级', status: 'draft', wordTarget: '1500' },
    3000,
  )
  assert.deepEqual(patch, {
    hookType: '反转',
    pleasureType: '升级',
    status: 'draft',
    wordTarget: 1500,
  })
})
