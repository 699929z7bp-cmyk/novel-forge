import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { ChapterRow, VolumeRow } from '../src/db/types'
import { groupChapters } from '../src/lib/chapterGroup'

function ch(id: number, index: number): ChapterRow {
  return {
    id,
    index,
    title: '',
    goal: '',
    conflict: '',
    hookType: '',
    pleasureType: '',
    characterIds: [],
    wordTarget: 0,
    content: '',
    status: 'draft',
    sideLine: '',
    viewpoint: '',
  }
}

function vol(id: number, index: number, title: string, from: number, to: number): VolumeRow {
  return { id, projectId: 1, index, title, goal: '', fromChapter: from, toChapter: to } as VolumeRow
}

test('按卷分组：无卷时全部归未分卷组，不带 volume', () => {
  const groups = groupChapters([ch(1, 1), ch(2, 2)], [])
  assert.equal(groups.length, 1)
  assert.equal(groups[0].label, '未分卷')
  assert.equal(groups[0].volume, undefined)
  assert.deepEqual(groups[0].chapters.map((c) => c.index), [1, 2])
})

test('按卷分组：组序按卷序，章按卷区间归属', () => {
  const volumes = [vol(10, 2, '风雪北境', 4, 6), vol(11, 1, '寒江初雪', 1, 3)]
  const chapters = [1, 2, 3, 4, 5, 6].map((i) => ch(i, i))
  const groups = groupChapters(chapters, volumes)
  assert.deepEqual(groups.map((g) => g.chapters.length), [3, 3])
  assert.deepEqual(groups.map((g) => g.chapters[0].index), [1, 4])
  assert.equal(groups[0].volume?.id, 11)
})

test('按卷分组：落在所有卷之外的章进兜底组，不丢章', () => {
  const groups = groupChapters([ch(1, 1), ch(2, 2), ch(3, 3)], [vol(11, 1, '寒江初雪', 1, 2)])
  assert.deepEqual(groups.map((g) => g.label), ['第 1 卷 · 寒江初雪', '未分卷'])
  assert.deepEqual(groups[1].chapters.map((c) => c.index), [3])
  assert.equal(groups.reduce((n, g) => n + g.chapters.length, 0), 3)
})
