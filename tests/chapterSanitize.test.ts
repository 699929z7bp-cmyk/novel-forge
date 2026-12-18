import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { safeStoryDay, safeWordTarget, sanitizeChapterRow } from '../src/lib/chapterSanitize'

test('safeStoryDay：非负整数才保留，负数/小数/0/非数字/空 回 null', () => {
  assert.equal(safeStoryDay(3), 3)
  assert.equal(safeStoryDay(0), 0)
  assert.equal(safeStoryDay(-2), null)
  assert.equal(safeStoryDay(2.5), null)
  assert.equal(safeStoryDay('abc'), null)
  assert.equal(safeStoryDay(''), null)
  assert.equal(safeStoryDay(null), null)
  assert.equal(safeStoryDay(undefined), null)
})

test('safeWordTarget：正整数保留，其余回兜底值', () => {
  const fb = 3000
  assert.equal(safeWordTarget(2000, fb), 2000)
  assert.equal(safeWordTarget(0, fb), fb)
  assert.equal(safeWordTarget(-500, fb), fb)
  assert.equal(safeWordTarget(2.5, fb), fb)
  assert.equal(safeWordTarget('abc', fb), fb)
  assert.equal(safeWordTarget('', fb), fb)
  assert.equal(safeWordTarget(null, fb), fb)
})

test('sanitizeChapterRow：脏数值被清洗，合法记录保留', () => {
  const row = sanitizeChapterRow(
    {
      projectId: 1,
      index: 7,
      title: '  标题  ',
      goal: '目标',
      conflict: '冲突',
      hookType: '悬念',
      pleasureType: '升级',
      characterIds: [1, '2', 3.9],
      tags: ['主线', 123, null],
      sideLine: 456,
      viewpoint: null,
      wordTarget: -100,
      content: '正文',
      status: 'done',
      storyDay: -3,
    },
    3000,
  )
  assert.equal(row.storyDay, null)
  assert.equal(row.wordTarget, 3000)
  assert.deepEqual(row.characterIds, [1, 2])
  assert.deepEqual(row.tags, ['主线'], '标签只保留字符串项')
  assert.equal(row.sideLine, '456', '支线非串转字符串保留')
  assert.equal(row.viewpoint, '', '视角空值归一空串')
  assert.equal(row.status, 'done')
  assert.equal(row.index, 7)
})

test('sanitizeChapterRow：缺字段与类型异常回默认，不崩', () => {
  const row = sanitizeChapterRow(null, 3000)
  assert.equal(row.projectId, 0)
  assert.equal(row.index, 0)
  assert.equal(row.title, '')
  assert.deepEqual(row.characterIds, [])
  assert.equal(row.wordTarget, 3000)
  assert.equal(row.storyDay, null)
  assert.equal(row.status, 'draft')
})
