import test from 'node:test'
import assert from 'node:assert/strict'
import { pickLast } from '../src/lib/lastSeen'

test('lastSeen: 只看当前章之前，取最大章号', () => {
  const hits = [
    { sourceId: 1, chapterIndex: 3 },
    { sourceId: 1, chapterIndex: 9 },
    { sourceId: 1, chapterIndex: 12 },
    { sourceId: 2, chapterIndex: 5 },
  ]
  const m = pickLast(hits, 10)
  assert.equal(m.get(1), 9, '第 12 章在身后，不能算「上次」')
  assert.equal(m.get(2), 5)
})

test('lastSeen: 本章不算「上一次」（本章正在写，不该提示自己）', () => {
  const m = pickLast([{ sourceId: 1, chapterIndex: 7 }], 7)
  assert.equal(m.get(1), undefined)
})

test('lastSeen: 一个人都没出现时返回空表，不报错', () => {
  assert.equal(pickLast([], 5).size, 0)
})
