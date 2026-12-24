import test from 'node:test'
import assert from 'node:assert/strict'
import { charLinkSummary, charLinks, clipNote } from '../src/lib/charLinks.ts'
import type { CharacterRow, RelationRow } from '../src/db/types.ts'

function ch(id: number, name: string): CharacterRow {
  return { id, projectId: 1, name, aliases: [], role: '助力者', tier: '配角' } as unknown as CharacterRow
}

function rel(id: number, from: number, to: number, type: string, extra: Partial<RelationRow> = {}): RelationRow {
  return { id, projectId: 1, fromId: from, toId: to, type, note: '', sinceChapter: null, createdAt: 1, updatedAt: 1, ...extra } as unknown as RelationRow
}

const people = [ch(1, '沈砚'), ch(2, '周岚'), ch(3, '老周')]

test('只收这个人身上的线，别人的线一条都不带', () => {
  const rows = [rel(1, 1, 2, '盟友'), rel(2, 2, 3, '对立'), rel(3, 3, 1, '师徒')]
  const d = charLinks(1, people, rows)
  assert.equal(d.total, 2)
  assert.deepEqual(d.items.map((x) => x.otherId).sort(), [2, 3])
})

test('方向按「这个人」的视角摆平：他指向别人 out，别人指向他 in', () => {
  const rows = [rel(1, 1, 2, '对峙'), rel(2, 3, 1, '上下级')]
  const d = charLinks(1, people, rows)
  const byOther = new Map(d.items.map((x) => [x.otherId, x.dir]))
  assert.equal(byOther.get(2), 'out')
  assert.equal(byOther.get(3), 'in')
})

test('对方名字从人物表取；被删掉的人显示「（已删除）」而不是留一个数字', () => {
  const rows = [rel(1, 1, 9, '盟友')]
  const d = charLinks(1, people, rows)
  assert.equal(d.items[0].otherName, '（已删除）')
})

test('按类型分组计数，多的在前', () => {
  const rows = [rel(1, 1, 2, '对立'), rel(2, 1, 3, '对立'), rel(3, 2, 1, '盟友')]
  const d = charLinks(1, people, rows)
  assert.deepEqual(d.byType, [
    { type: '对立', count: 2 },
    { type: '盟友', count: 1 },
  ])
})

test('摘要行写「共 N 条 · 类型 数量」，一条都没有时给空串', () => {
  const rows = [rel(1, 1, 2, '对立'), rel(2, 1, 3, '对立'), rel(3, 2, 1, '盟友')]
  assert.equal(charLinkSummary(charLinks(1, people, rows)), '共 3 条 · 对立 2 · 盟友 1')
  assert.equal(charLinkSummary(charLinks(1, people, [])), '')
})

test('没有 id（新建还没存）时一律空，不去库里猜', () => {
  const rows = [rel(1, 1, 2, '盟友')]
  assert.equal(charLinks(null, people, rows).total, 0)
  assert.equal(charLinks(undefined, people, rows).total, 0)
})

test('一句话说明截到 42 字，多的挂省略号；空白折叠成单个空格', () => {
  assert.equal(clipNote('  张三\n\n是他师兄  '), '张三 是他师兄')
  const long = '一'.repeat(60)
  assert.equal(clipNote(long).length, 43)
  assert.ok(clipNote(long).endsWith('…'))
})

test('同类型内按对方名字排，顺序稳定（不随插入顺序抖）', () => {
  const rows = [rel(1, 1, 3, '盟友'), rel(2, 1, 2, '盟友')]
  const d1 = charLinks(1, people, rows)
  const d2 = charLinks(1, people, [...rows].reverse())
  assert.deepEqual(
    d1.items.map((x) => x.otherName),
    d2.items.map((x) => x.otherName),
  )
})
