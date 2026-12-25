import test from 'node:test'
import assert from 'node:assert/strict'
import {
  GROUP_MIN,
  defaultOpenTypes,
  groupCaption,
  groupRelations,
  groupsFoot,
  shouldGroup,
  typeOf,
} from '../src/lib/relationGroups.ts'
import type { RelationRow } from '../src/db/types.ts'

function rel(
  id: number,
  from: number,
  to: number,
  type: string,
  sinceChapter: number | null = null,
): RelationRow {
  return {
    id,
    projectId: 1,
    fromId: from,
    toId: to,
    type,
    note: '',
    sinceChapter,
    createdAt: 1,
    updatedAt: 1,
  } as unknown as RelationRow
}

test('一页装不下才分组：10 条平铺，11 条起分组', () => {
  assert.equal(shouldGroup(0), false)
  assert.equal(shouldGroup(10), false)
  assert.equal(shouldGroup(11), true)
  assert.equal(GROUP_MIN, 11)
})

test('按类型收成一类一组，条数多的在前', () => {
  const rows = [
    rel(1, 1, 2, '对立', 3),
    rel(2, 1, 3, '盟友', 5),
    rel(3, 2, 3, '对立', 7),
    rel(4, 3, 4, '盟友', 9),
    rel(5, 1, 4, '对立', 11),
  ]
  const g = groupRelations(rows)
  assert.deepEqual(g.map((x) => x.type), ['对立', '盟友'])
  assert.deepEqual(g.map((x) => x.rows.length), [3, 2])
})

test('同条数按类型名拼音排，顺序不随插入顺序抖', () => {
  const a = [rel(1, 1, 2, '师徒'), rel(2, 1, 3, '对立')]
  const b = [rel(2, 1, 3, '对立'), rel(1, 1, 2, '师徒')]
  assert.deepEqual(groupRelations(a).map((x) => x.type), groupRelations(b).map((x) => x.type))
})

test('组内按建立章升序，没记章的排最后', () => {
  const rows = [
    rel(1, 1, 2, '盟友', null),
    rel(2, 1, 3, '盟友', 8),
    rel(3, 2, 4, '盟友', 2),
  ]
  const g = groupRelations(rows)[0]
  assert.deepEqual(g.rows.map((r) => r.sinceChapter), [2, 8, null])
})

test('同章按 fromId、再按 id 排，不会来回跳', () => {
  const rows = [rel(5, 9, 1, '盟友', 3), rel(4, 2, 1, '盟友', 3), rel(6, 2, 7, '盟友', 3)]
  const g = groupRelations(rows)[0]
  assert.deepEqual(g.rows.map((r) => r.id), [4, 6, 5])
})

test('没记章的单算一列，组头要说得出口', () => {
  const rows = [rel(1, 1, 2, '对立', null), rel(2, 1, 3, '对立', 4), rel(3, 2, 4, '对立', null)]
  const g = groupRelations(rows)[0]
  assert.equal(g.nochapter, 2)
  assert.equal(groupCaption(g), '对立 · 3 条（2 条未标章）')
  const clean = groupRelations([rel(9, 1, 2, '盟友', 4)])[0]
  assert.equal(groupCaption(clean), '盟友 · 1 条')
})

test('类型空着的行归到「关系」，不掉出列表', () => {
  assert.equal(typeOf(rel(1, 1, 2, '  ', 4)), '关系')
  assert.equal(typeOf(rel(2, 1, 3, '', 4)), '关系')
  const g = groupRelations([rel(1, 1, 2, ''), rel(2, 1, 3, '盟友')])
  assert.deepEqual(g.map((x) => x.type).sort(), ['关系', '盟友'].sort())
})

test('默认只展开最大的那一组；空数组给空', () => {
  const rows = [rel(1, 1, 2, '盟友', 3), rel(2, 1, 3, '对立', 5), rel(3, 2, 4, '盟友', 6)]
  assert.deepEqual(defaultOpenTypes(groupRelations(rows)), ['盟友'])
  assert.deepEqual(defaultOpenTypes([]), [])
})

test('底部小字写总数与类数；没有组时给空串', () => {
  const rows = [rel(1, 1, 2, '盟友', 3), rel(2, 1, 3, '对立', 5), rel(3, 2, 4, '盟友', 6)]
  assert.equal(groupsFoot(groupRelations(rows), 3), '共 3 条 · 2 类 —— 点类型收放，一次只看一类')
  assert.equal(groupsFoot([], 0), '')
})
