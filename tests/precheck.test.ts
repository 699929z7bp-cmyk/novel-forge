import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { precheckExport } from '../src/lib/export/precheck'
import { makeChapter, makeVolume } from './support'
import type { ChapterRow, ForeshadowRow, VolumeRow } from '../src/db/types'

const written = (index: number, over: Partial<ChapterRow> = {}) =>
  makeChapter(1, { index, id: index, content: '这一章有正文内容。', status: 'done', ...over })

test('全无正文 → error：no-content', () => {
  const rows = [makeChapter(1, { index: 1, content: '' })]
  const issues = precheckExport(rows, [])
  assert.equal(issues[0].code, 'no-content')
  assert.equal(issues[0].level, 'error')
})

test('有空章、章号缺号 → 对应 warn', () => {
  const rows = [written(1), written(2, { content: '   ' }), written(4)]
  const issues = precheckExport(rows, [])
  assert.ok(issues.some((i) => i.code === 'empty-chapter'), '应提示空章')
  assert.equal(issues.find((i) => i.code === 'empty-chapter')?.chapter, 2, '空章要能一键跳过去')
  assert.ok(issues.some((i) => i.code === 'gap-index'), '应提示缺号')
})

test('卷区间越界、两卷重叠 → 对应 warn', () => {
  const rows = [written(1), written(2), written(3), written(4)]
  const vols: VolumeRow[] = [
    makeVolume(1, { index: 1, fromChapter: 1, toChapter: 99 }),
    makeVolume(1, { index: 2, fromChapter: 2, toChapter: 3 }),
  ]
  const issues = precheckExport(rows, vols)
  assert.ok(issues.some((i) => i.code === 'volume-out-of-range'), '应提示卷越界')
  assert.ok(issues.some((i) => i.code === 'volume-overlap'), '应提示卷重叠')
})

test('有正文的章里草稿占八成以上 → draft-heavy', () => {
  const rows = [written(1, { status: 'draft' }), written(2, { status: 'draft' }), written(3, { status: 'draft' }), written(4, { status: 'draft' }), written(5, { status: 'done' })]
  const issues = precheckExport(rows, [])
  assert.ok(issues.some((i) => i.code === 'draft-heavy'))
})

test('未回收伏笔 → 导出前提醒，并给出可跳回的埋设章', () => {
  const rows = [written(1), written(2), written(3)]
  const fs: ForeshadowRow[] = [
    {
      projectId: 1,
      index: 1,
      plantChapter: 2,
      content: '井底的旧钟',
      planChapter: null,
      resolved: false,
      createdAt: 1,
      updatedAt: 1,
    },
    {
      projectId: 1,
      index: 2,
      plantChapter: 1,
      content: '已回收的线索',
      planChapter: null,
      resolved: true,
      createdAt: 1,
      updatedAt: 1,
    },
  ]
  const issues = precheckExport(rows, [], fs)
  const hit = issues.find((i) => i.code === 'unresolved-foreshadow')
  assert.ok(hit, '未回收伏笔要在导出前说一声')
  assert.match(hit.message, /井底的旧钟/)
  assert.equal(hit.chapter, 2, '要能一键跳回埋设章')
  assert.deepEqual(precheckExport(rows, [], [fs[1]]), [], '已回收的不许再报')
})

test('干净数据 → 无告警', () => {
  const rows = [written(1), written(2), written(3)]
  assert.deepEqual(precheckExport(rows, []), [])
})

test('卷号重复 → warn：volume-duplicate-index', () => {
  const rows = [written(1), written(2), written(3)]
  const vols: VolumeRow[] = [
    makeVolume(1, { index: 1, fromChapter: 1, toChapter: 2 }),
    makeVolume(1, { index: 1, fromChapter: 3, toChapter: 3 }),
  ]
  const issues = precheckExport(rows, vols)
  assert.ok(issues.some((i) => i.code === 'volume-duplicate-index'))
})

test('反向 / 非法区间 → volume-out-of-range（与大纲体检同口径）', () => {
  const rows = [written(1), written(2), written(3)]
  const vols: VolumeRow[] = [
    makeVolume(1, { index: 1, fromChapter: 5, toChapter: 1 }),
    makeVolume(1, { index: 2, fromChapter: 0, toChapter: 3 }),
  ]
  const issues = precheckExport(rows, vols)
  assert.equal(issues.filter((i) => i.code === 'volume-out-of-range').length, 2)
})