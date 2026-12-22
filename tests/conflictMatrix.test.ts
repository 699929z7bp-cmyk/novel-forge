import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MAIN_ROLES,
  buildMatrix,
  cellLabel,
  cellTitle,
  familyOf,
  pairKey,
  weightOf,
} from '../src/lib/conflictMatrix'
import type { CharacterRow, RelationRow } from '../src/db/types'

/**
 * 群像冲突矩阵（B11）。
 * 一张表的价值全在「空着的格子」上，所以断言的权重也压在缺口与聚合口径。
 */

const person = (id: number, name: string, role: string): CharacterRow =>
  ({ id, projectId: 1, name, role, aliases: [], want: '', obstacle: '', relationCurve: '', createdAt: id, updatedAt: id }) as CharacterRow

const rel = (id: number, fromId: number, toId: number, type: string, extra: Partial<RelationRow> = {}): RelationRow =>
  ({ id, projectId: 1, fromId, toId, type, sinceChapter: null, note: '', createdAt: id, updatedAt: id, ...extra }) as RelationRow

const cast = [
  person(1, '周岚', '主角'),
  person(2, '顾长风', '主要对手'),
  person(3, '沈砚', '助力者'),
  person(4, '白七', '情感线'),
]

test('格子键无序：A-B 与 B-A 落同一格', () => {
  assert.equal(pairKey(3, 1), pairKey(1, 3))
})

test('家族与轻重：对立最重，情感类最轻，自定义类型算「其他」', () => {
  assert.equal(familyOf('对立'), 'clash')
  assert.equal(familyOf('盟友'), 'bond')
  assert.equal(familyOf('师徒'), 'rank')
  assert.equal(familyOf('契约'), 'other')
  assert.equal(weightOf('对立'), 3)
  assert.ok(weightOf('对立') > weightOf('竞争'))
  assert.equal(weightOf('契约'), 1)
})

test('一对人两条关系：合并成一格，类型都留着、建章取最早的、家族取最重的', () => {
  const m = buildMatrix(cast, [
    rel(1, 1, 2, '盟友', { sinceChapter: 3 }),
    rel(2, 2, 1, '对立', { sinceChapter: 5, note: '第三卷翻脸' }),
  ])
  const cell = m.cells.get(pairKey(1, 2))
  assert.ok(cell)
  assert.deepEqual([...cell.types].sort(), ['对立', '盟友'].sort())
  assert.equal(cell.types[0], '盟友') // 插入顺序：先建的那条在前
  assert.equal(cell.since, 3)
  assert.equal(cell.family, 'clash')
  assert.equal(cell.note, '第三卷翻脸')
  assert.equal(cellLabel(cell), '盟友+1') // 两种关系收成「主类型+1」，格子放得下
})

test('覆盖率：4 人 6 对，连 2 对 = 33%', () => {
  const m = buildMatrix(cast, [rel(1, 1, 2, '对立'), rel(2, 1, 3, '师徒')])
  assert.equal(m.pairs, 6)
  assert.equal(m.linked, 2)
  assert.equal(m.density, 33)
})

test('缺口只报主线：主角 vs 主要对手 / 情感线没连线要点出来，配角没连线不算', () => {
  const m = buildMatrix(cast, [rel(1, 1, 3, '师徒')])
  const names = m.gaps.map((g) => `${g.a.name}-${g.b.name}`)
  // 1 主角、2 主要对手、4 情感线 三人两两无关系 → 3 个缺口；3 是助力者，不进缺口
  assert.equal(m.gaps.length, 3, names.join(' / '))
  assert.ok(names.includes('周岚-顾长风'))
  assert.ok(names.includes('周岚-白七'))
  assert.ok(names.includes('顾长风-白七'))
  assert.equal(
    names.some((x) => x.includes('沈砚')),
    false,
  )
  // 排在最前的是「主角 vs 对手」
  assert.equal(m.gaps[0].a.name, '周岚')
  assert.equal(m.gaps[0].b.name, '顾长风')
})

test('孤岛：一条关系都没有的人单列（先于矩阵要处理的那批）', () => {
  const m = buildMatrix(cast, [rel(1, 1, 2, '对立')])
  assert.deepEqual(
    m.islands.map((p) => p.name).sort(),
    ['沈砚', '白七'],
  )
})

test('只含主线 / 人数上限：矩阵不为了全量而画成一片空白', () => {
  const m = buildMatrix(cast, [rel(1, 1, 2, '对立')], { onlyMain: true })
  assert.deepEqual(
    m.people.map((p) => p.name),
    ['周岚', '顾长风', '白七'],
  )
  const capped = buildMatrix(cast, [], { max: 2 })
  assert.equal(capped.people.length, 2)
  assert.equal(capped.pairs, 1)
})

test('自己和自己不算一对：fromId === toId 直接丢', () => {
  const m = buildMatrix(cast, [rel(1, 1, 1, '对立')])
  assert.equal(m.linked, 0)
})

test('格子的说明文字：没关系的说「没有任何关系」，有关系的带章与备注', () => {
  assert.equal(cellTitle(undefined, '周岚', '白七'), '周岚 与 白七：没有任何关系')
  const cell = { types: ['对立'], since: 3, note: '', family: 'clash' as const, weight: 3 }
  const t = cellTitle(cell, '周岚', '顾长风')
  assert.ok(t.includes('对立') && t.includes('第 3 章起'))
  assert.equal(MAIN_ROLES.includes('主角'), true)
})
