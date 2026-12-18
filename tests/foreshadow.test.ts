import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { ChapterRow, ForeshadowRow } from '../src/db/types'
import {
  writtenProgress,
  foreshadowState,
  overdueBy,
  foreshadowCounts,
  crowdedByChapter,
  nearestPlanChapter,
  rankOf,
  stateLabel,
} from '../src/lib/foreshadow'

const ch = (index: number, content: string): ChapterRow => ({
  id: index,
  projectId: 1,
  index,
  title: '',
  content,
  status: 'draft',
  wordTarget: null,
  createdAt: 0,
  updatedAt: 0,
})

const f = (over: Partial<ForeshadowRow> = {}): ForeshadowRow => ({
  id: 1,
  projectId: 1,
  plantChapter: null,
  content: '一条伏笔',
  planChapter: null,
  resolved: false,
  note: '',
  createdAt: 0,
  updatedAt: 0,
  ...over,
})

test('逾期基准：只认有正文的章，细纲排到 60 章但只写了 20 章就是 20', () => {
  const chapters = [ch(1, '正文'), ch(20, '正文'), ch(60, '')]
  assert.equal(writtenProgress(chapters), 20)
  assert.equal(writtenProgress([]), 0)
  assert.equal(writtenProgress([ch(9, '   '), ch(3, '字')]), 3)
})

test('状态判定：回收优先、空计划章不逾期、计划章等于当前章算逾期', () => {
  assert.equal(foreshadowState(f({ resolved: true, planChapter: 1 }), 99), 'resolved')
  assert.equal(foreshadowState(f({ planChapter: null }), 99), 'open')
  assert.equal(foreshadowState(f({ planChapter: 20 }), 19), 'open')
  assert.equal(foreshadowState(f({ planChapter: 20 }), 20), 'late')
  assert.equal(overdueBy(f({ planChapter: 20 }), 25), 5)
  assert.equal(overdueBy(f({ planChapter: 20, resolved: true }), 25), 0)
  assert.equal(overdueBy(f({ planChapter: null }), 25), 0)
})

test('计数：未回收不含逾期，缺回收章单独计', () => {
  const rows = [
    f({ id: 1, resolved: true, planChapter: 5 }),
    f({ id: 2, planChapter: 3 }),
    f({ id: 3, planChapter: 99 }),
    f({ id: 4, planChapter: null }),
  ]
  const c = foreshadowCounts(rows, 10)
  // open 只数「还没到回收章」的：第 3 条排在第 99 章 + 第 4 条没排章 = 2 条；逾期单独计
  assert.deepEqual(c, { all: 4, open: 2, late: 1, resolved: 1, missingPlan: 1 })
  assert.equal(nearestPlanChapter(rows), 3)
  assert.deepEqual(nearestPlanChapter([f({ planChapter: null })]), null)
})

test('拥挤按章计数：一次遍历，已回收不计，低于阈值不返回', () => {
  const rows = [
    f({ id: 1, planChapter: 12 }),
    f({ id: 2, planChapter: 12 }),
    f({ id: 3, planChapter: 12 }),
    f({ id: 4, planChapter: 12, resolved: true }),
    f({ id: 5, planChapter: 7 }),
  ]
  const m = crowdedByChapter(rows, 3)
  assert.deepEqual([...m.entries()], [[12, 3]])
  assert.equal(crowdedByChapter(rows, 4).size, 0)
})

test('排序权重与文案：逾期最前、已回收最后', () => {
  const rows = [f({ resolved: true }), f({ planChapter: 3 }), f({ planChapter: 99 })]
  assert.deepEqual(rows.map((r) => rankOf(r, 10)).sort(), [0, 1, 2])
  assert.equal(stateLabel('late'), '已逾期')
  assert.equal(stateLabel('open'), '未回收')
  assert.equal(stateLabel('resolved'), '已回收')
})
