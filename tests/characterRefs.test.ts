import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  characterRefs,
  danglingTotal,
  deleteNoteOf,
  hasLive,
  purgePlan,
  splitIds,
  withoutId,
} from '../src/lib/characterRefs'

/** B3 / C-P0-3：删人之后的引用清理与计数口径 */

const chapters = [
  { id: 1, index: 1, characterIds: [1, 2] },
  { id: 2, index: 2, characterIds: [2, 3] },
  { id: 3, index: 3, characterIds: [] },
]
const volumes = [
  { id: 10, title: '第一卷', characterIds: [1, 2] },
  { id: 11, title: '第二卷', characterIds: [3] },
]

test('characterRefs：算出这个人被哪些章 / 卷挂靠', () => {
  const hit = characterRefs(1, chapters, volumes)
  assert.equal(hit.chapterCount, 1)
  assert.equal(hit.volumeCount, 1)
  assert.deepEqual(hit.chapters.map((c) => c.id), [1])
  assert.deepEqual(hit.volumes.map((v) => v.id), [10])
})

test('characterRefs：老行没有 characterIds 也不炸', () => {
  const hit = characterRefs(1, [{ id: 9 }], [{}])
  assert.equal(hit.chapterCount, 0)
  assert.equal(hit.volumeCount, 0)
})

test('withoutId：只摘这一个，其它 id 与顺序不动', () => {
  assert.deepEqual(withoutId([3, 1, 2, 1], 1), [3, 2])
  assert.deepEqual(withoutId([], 1), [])
})

test('deleteNoteOf：把后果说全（章、卷、关系）', () => {
  const note = deleteNoteOf({ chapters: [], volumes: [], chapterCount: 3, volumeCount: 2 }, 4)
  assert.ok(note.includes('3 章的出场名单'))
  assert.ok(note.includes('2 卷的本卷人物'))
  assert.ok(note.includes('4 条关系线'))
  assert.ok(note.includes('回收站'))
})

test('deleteNoteOf：没人引用时不吓人', () => {
  const note = deleteNoteOf({ chapters: [], volumes: [], chapterCount: 0, volumeCount: 0 }, 0)
  assert.ok(note.includes('没有被任何章节'))
})

test('hasLive / splitIds：计数只认活着的人', () => {
  const alive = new Set([2, 3])
  assert.equal(hasLive([1], alive), false)
  assert.equal(hasLive([1, 2], alive), true)
  assert.equal(hasLive(undefined, alive), false)
  assert.deepEqual(splitIds([1, 2], alive), { alive: [2], dangling: [1] })
})

test('danglingTotal：章节 + 卷一起数', () => {
  const alive = new Set([2])
  // 章 1: [1,2] → 1 个失效；章 2: [2,3] → 1；卷 10: [1,2] → 1；卷 11: [3] → 1
  assert.equal(danglingTotal(chapters, volumes, alive), 4)
})

test('purgePlan：只返回真有变化的行，且不误删活人', () => {
  const alive = new Set([2])
  const plan = purgePlan(chapters, volumes, alive)
  assert.deepEqual(
    plan.map((r) => [r.id, r.characterIds]),
    [
      [1, [2]],
      [2, [2]],
      [10, [2]],
      [11, []],
    ],
  )
})
