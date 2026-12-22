import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { REL_FILTERS, emptyFilterText, filterCounts, filterRelations } from '../src/lib/relationFilter'
import type { RelationRow } from '../src/db/types'

/**
 * 关系区的三种看法（B7，C-P1-1 / C-P1-11）。
 * chip 上的数字、点下去剩几行、空态怎么说，三处必须同源 —— 否则就是「显示 2 处，点进去 0 条」。
 */

const rel = (id: number, fromId: number, toId: number, type = '盟友', sinceChapter: number | null = 1): RelationRow =>
  ({
    id,
    gid: `g${id}`,
    projectId: 1,
    fromId,
    toId,
    type,
    sinceChapter,
    note: '',
    createdAt: 0,
    updatedAt: 0,
  }) as RelationRow

const list = [
  rel(1, 1, 2, '对立', 1),
  rel(2, 1, 3, '盟友', null),
  rel(3, 3, 99, '师徒', 2), // 悬空：99 已删 —— issueIds 会给 3
  rel(4, 1, 3, '盟友', 3), // 重复 —— issueIds 也会给 4
  rel(5, 2, 3, '竞争', null),
]

test('focusId：只留这个人参与的边', () => {
  assert.deepEqual(
    filterRelations(list, { focusId: 2 }).map((r) => r.id),
    [1, 5],
  )
  assert.equal(filterRelations(list, { focusId: 42 }).length, 0, '没这个人就是空，不是全部')
})

test('只看硬伤：只认 issueIds，重复 id 不会把行数放大', () => {
  assert.deepEqual(
    filterRelations(list, { filter: 'issue', issueIds: [3, 4, 4] }).map((r) => r.id),
    [3, 4],
  )
  assert.equal(
    filterRelations(list, { filter: 'issue', issueIds: [] }).length,
    0,
    '没有硬伤时「只看硬伤」是 0 条，不能退化成全部',
  )
})

test('未标章：只留 sinceChapter 为空的', () => {
  assert.deepEqual(
    filterRelations(list, { filter: 'nochapter' }).map((r) => r.id),
    [2, 5],
  )
})

test('三种筛选叠加 focusId 与类型', () => {
  assert.deepEqual(
    filterRelations(list, { focusId: 1, type: '盟友', filter: 'nochapter' }).map((r) => r.id),
    [2],
  )
  assert.equal(filterRelations(list, { focusId: 3, type: '师徒' }).length, 1)
})

test('filterCounts：数字先叠 focus / 类型，但不叠当前筛选', () => {
  const c = filterCounts(list, { issueIds: [3, 4] })
  assert.deepEqual(c, { all: 5, issue: 2, nochapter: 2 })

  const f = filterCounts(list, { focusId: 1, issueIds: [3, 4] })
  assert.deepEqual(f, { all: 3, issue: 1, nochapter: 1 }, '只看沈砚：3 条里 1 条硬伤、1 条未标章')

  const t = filterCounts(list, { type: '盟友', issueIds: [3, 4] })
  assert.deepEqual(t, { all: 2, issue: 1, nochapter: 1 })
})

test('chip 的顺序与文案固定：全部 / 只看硬伤 / 未标章', () => {
  assert.deepEqual(
    REL_FILTERS.map((f) => f.key),
    ['all', 'issue', 'nochapter'],
  )
  assert.deepEqual(
    REL_FILTERS.map((f) => f.label),
    ['全部', '只看硬伤', '未标章'],
  )
})

test('被筛空 ≠ 真没有：空态文案分得清', () => {
  assert.match(emptyFilterText({ filter: 'issue' }), /没有硬伤关系/)
  assert.match(emptyFilterText({ filter: 'nochapter' }), /每条关系都记了建立章/)
  assert.match(emptyFilterText({ type: '师徒' }), /没有「师徒」这类关系/)
  assert.equal(emptyFilterText({ focusId: null }), '', '什么都没筛时不该抢空态的话')
})
