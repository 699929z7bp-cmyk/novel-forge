import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { chapterQuery } from '../src/lib/chapterSearch'

test('章节搜索：第12章 / 12章 / 12 都能命中同一章', () => {
  for (const raw of ['12', '第12章', '第 12 章', '12章', '  第12章  ']) {
    assert.equal(chapterQuery(raw), '12', `${raw} 应归一为 12`)
  }
})

test('章节搜索：标题关键词原样保留，只去首尾空白', () => {
  assert.equal(chapterQuery('  雪夜  '), '雪夜')
  assert.equal(chapterQuery(''), '')
  assert.equal(chapterQuery('第12章 雪夜'), '第12章 雪夜', '章号加标题不是纯章号写法，不强行改写')
})
