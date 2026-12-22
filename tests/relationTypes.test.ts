import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  RELATION_TYPES,
  RELATION_TYPE_MAXCOUNT,
  RELATION_TYPE_MAXLEN,
  mergeRelationType,
  relationHubs,
  relationTypeOptions,
} from '../src/lib/relations'
import { cardHeight, cardSheetHeight, personCard } from '../src/lib/export/card'
import type { CharacterRow, RelationRow } from '../src/db/types'

/**
 * C-P2-1 自定义关系类型 / C-P2-2 枢纽 top3 / C-P2-4 长图高度。
 * 三件都靠纯函数算，所以断言直接压在口径上：不重名、不越界、排序稳定。
 */

const person = (id: number, name: string): CharacterRow =>
  ({
    id,
    projectId: 1,
    name,
    role: '助力者',
    aliases: [],
    want: '',
    obstacle: '',
    relationCurve: '',
    createdAt: id,
    updatedAt: id,
  }) as CharacterRow

const rel = (id: number, fromId: number, toId: number): RelationRow =>
  ({
    id,
    projectId: 1,
    fromId,
    toId,
    type: '盟友',
    sinceChapter: null,
    note: '',
    createdAt: id,
    updatedAt: id,
  }) as RelationRow

test('relationTypeOptions：预设 8 种永远在，自建的接在后面', () => {
  assert.deepEqual(relationTypeOptions(), [...RELATION_TYPES])
  assert.deepEqual(relationTypeOptions(['夺舍']), [...RELATION_TYPES, '夺舍'])
})

test('relationTypeOptions：重名 / 空串 / 超长都被清掉', () => {
  const list = relationTypeOptions(['盟友', '  ', '一二三四五六七八', '盟友'])
  assert.equal(list.length, RELATION_TYPES.length + 1)
  assert.equal(list[RELATION_TYPES.length], '一二三四五六')
  assert.equal(new Set(list).size, list.length)
})

test('relationTypeOptions：自建超过上限就截断（不让下拉框变成一篇文章）', () => {
  const many = Array.from({ length: RELATION_TYPE_MAXCOUNT + 5 }, (_, i) => `类型${i}`)
  assert.equal(relationTypeOptions(many).length, RELATION_TYPES.length + RELATION_TYPE_MAXCOUNT)
})

test('mergeRelationType：新名字加得进去，返回的 type 就是它', () => {
  const r = mergeRelationType(['夺舍'], ' 追 杀 ')
  assert.equal(r.added, true)
  assert.equal(r.type, '追杀')
  assert.deepEqual(r.list, ['夺舍', '追杀'])
})

test('mergeRelationType：和预设重名不算新增，但能直接用', () => {
  const r = mergeRelationType(['夺舍'], '盟友')
  assert.equal(r.added, false)
  assert.equal(r.reason, 'dup')
  assert.equal(r.type, '盟友')
  assert.deepEqual(r.list, ['夺舍'])
})

test('mergeRelationType：超过 6 个字按 6 个字存（下拉框宽度是硬的）', () => {
  const r = mergeRelationType([], '一二三四五六七八九')
  assert.equal(r.type.length, RELATION_TYPE_MAXLEN)
  assert.equal(r.type, '一二三四五六')
})

test('mergeRelationType：满了就不加，reason=limit；空串 reason=empty', () => {
  const full = Array.from({ length: RELATION_TYPE_MAXCOUNT }, (_, i) => `型${i}`)
  const r = mergeRelationType(full, '新的')
  assert.equal(r.added, false)
  assert.equal(r.reason, 'limit')
  assert.equal(r.list.length, RELATION_TYPE_MAXCOUNT)
  assert.equal(mergeRelationType([], '   ').reason, 'empty')
})

test('relationHubs：按度数排 top3，孤岛不进榜', () => {
  const people = [person(1, '周岚'), person(2, '顾长风'), person(3, '沈砚'), person(4, '袁九')]
  const rels = [rel(1, 1, 2), rel(2, 1, 3), rel(3, 2, 3)]
  const hubs = relationHubs(people, rels)
  assert.equal(hubs.length, 3)
  // 三人都是 2 条：同分按拼音（顾 g < 沈 s < 周 z），不是按建人顺序
  assert.deepEqual(
    hubs.map((h) => h.name),
    ['顾长风', '沈砚', '周岚'],
  )
  assert.deepEqual(
    hubs.map((h) => h.count),
    [2, 2, 2],
  )
  assert.ok(!hubs.some((h) => h.name === '袁九'))
})

test('relationHubs：同分时按名字拼音，名次不随插入顺序跳', () => {
  const people = [person(1, '周岚'), person(2, '白七')]
  const a = relationHubs(people, [rel(1, 1, 2)])
  // 单条边两边同分，排序只由名字决定
  assert.deepEqual(
    a.map((h) => h.name),
    ['白七', '周岚'],
  )
})

test('relationHubs：指向已删人物的边不算度数', () => {
  const people = [person(1, '周岚')]
  assert.deepEqual(relationHubs(people, [rel(1, 1, 99)]), [])
})

test('cardSheetHeight：N 张 = 各自高度之和 + 卡间空；0 张是 0', () => {
  const a = personCard('长夜行', { name: '周岚', want: '查清父亲死因' })
  const b = personCard('长夜行', { name: '顾长风', want: '' })
  const gap = cardSheetHeight([a, b]) - cardHeight(a) - cardHeight(b)
  assert.equal(gap, 24)
  assert.equal(cardSheetHeight([]), 0)
})
