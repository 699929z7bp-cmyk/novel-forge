import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { CHAR_SORTS, manualOrder, sortCharacters } from '../src/lib/charSort'
import type { CharacterRow } from '../src/db/types'

/**
 * 人物档案排序（B9，C-P1-10）。
 * 以前只有 createdAt 一种顺序，30 人的书里想「主角先」只能自己找。
 */

const row = (id: number, name: string, role: string, extra: Partial<CharacterRow> = {}): CharacterRow =>
  ({
    id,
    projectId: 1,
    name,
    aliases: [],
    role,
    want: '',
    obstacle: '',
    relationCurve: '',
    firstChapter: null,
    createdAt: 1000 + id,
    updatedAt: 1000 + id,
    ...extra,
  }) as CharacterRow

const names = (rows: CharacterRow[]) => rows.map((r) => r.name)

test('手动：尊重 order；没写 order 的按建卡时间垫在后面', () => {
  const rows = [
    row(1, '甲', '助力者'),
    row(2, '乙', '助力者', { order: 1 }),
    row(3, '丙', '助力者', { order: 2 }),
  ]
  assert.deepEqual(names(sortCharacters(rows, 'manual')), ['乙', '丙', '甲'])
})

test('功能位：主角 → 对手 → 助力 → 情感线 → 对照组', () => {
  const rows = [
    row(1, '对照组甲', '对照组'),
    row(2, '助力甲', '助力者'),
    row(3, '主角甲', '主角'),
    row(4, '终极甲', '终极对手'),
    row(5, '主要甲', '主要对手'),
  ]
  assert.deepEqual(names(sortCharacters(rows, 'role')), ['主角甲', '主要甲', '终极甲', '助力甲', '对照组甲'])
})

test('首现章：正文实测优先于手填，都没出现的垫底', () => {
  const rows = [
    row(1, '手填1章', '助力者', { firstChapter: 1 }),
    row(2, '正文9章', '助力者', { firstChapter: 1 }),
    row(3, '没出现', '助力者'),
  ]
  const seen = new Map([[2, { firstSeen: 9 }], [1, { firstSeen: 3 }]])
  assert.deepEqual(names(sortCharacters(rows, 'first', { seen })), ['手填1章', '正文9章', '没出现'])
})

test('姓名：按中文拼音排（阿 < 白 < 陈）', () => {
  const rows = [row(1, '陈三', '助力者'), row(2, '阿七', '助力者'), row(3, '白二', '助力者')]
  assert.deepEqual(names(sortCharacters(rows, 'name')), ['阿七', '白二', '陈三'])
})

test('manualOrder 把当前顺序夯成 1..N（交换前先铺好序号）', () => {
  const rows = [row(3, '丙', '助力者'), row(1, '甲', '助力者', { order: 1 }), row(2, '乙', '助力者', { order: 2 })]
  assert.deepEqual(manualOrder(rows), [
    { id: 1, order: 1 },
    { id: 2, order: 2 },
    { id: 3, order: 3 },
  ])
})

test('四种排序都在选择器里，且每条带一句人话说明', () => {
  assert.deepEqual(
    CHAR_SORTS.map((s) => s.key),
    ['manual', 'role', 'first', 'name'],
  )
  assert.equal(
    CHAR_SORTS.every((s) => s.hint.length > 6),
    true,
  )
})
