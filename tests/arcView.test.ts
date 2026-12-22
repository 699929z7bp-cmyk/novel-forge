import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { ARC_SORTS, groupArcs, sortArcs, sortHint } from '../src/lib/arcView'
import type { ArcEntry } from '../src/lib/pedigree'
import type { CharacterRow } from '../src/db/types'

/**
 * 弧线速览的分区与排序（B8，C-P1-5）。
 * 以前只有一条平铺列表、顺序写死；「正文未出现」的人靠一枚黄徽章混在已登场的人里。
 */

const entry = (
  name: string,
  role: string,
  source: ArcEntry['source'],
  firstChapter: number | null,
  filled = 3,
): ArcEntry => ({
  char: { id: name.length, name, role } as unknown as CharacterRow,
  firstChapter,
  plannedFirst: source === 'plan' ? firstChapter : null,
  firstSeen: source === 'text' ? firstChapter : null,
  source,
  onStage: firstChapter != null,
  three: { want: filled > 0, obstacle: filled > 1, relationCurve: filled > 2, filled },
})

const list = [
  entry('周岚', '助力者', 'none', null, 0),
  entry('沈砚', '主角', 'text', 1, 3),
  entry('顾长风', '主要对手', 'text', 3, 2),
  entry('苏晚', '情感线', 'plan', 9, 1),
  entry('陈九', '先祖', 'none', null, 3),
]

test('groupArcs：三档顺序固定，空的分区不返回', () => {
  const g = groupArcs(list)
  assert.deepEqual(
    g.map((x) => x.key),
    ['text', 'plan', 'none'],
  )
  assert.deepEqual(
    g.map((x) => x.items.map((i) => i.char.name)),
    [
      ['沈砚', '顾长风'],
      ['苏晚'],
      ['周岚', '陈九'],
    ],
  )
  assert.equal(groupArcs(list.filter((e) => e.source === 'text')).length, 1, '只有一档时就只出一档')
})

test('groupArcs：默认在分区内按章号排，没章号的排最后', () => {
  const none = groupArcs(list).find((g) => g.key === 'none')!
  assert.deepEqual(
    none.items.map((i) => i.char.name),
    ['周岚', '陈九'],
  )
})

test('sortArcs：按功能位 —— 主角 → 对手 → 助力，未登记的排最后', () => {
  const s = sortArcs(list, 'role')
  assert.deepEqual(
    s.map((i) => i.char.role),
    ['主角', '主要对手', '助力者', '情感线', '先祖'],
  )
})

test('sortArcs：按三件套缺口 —— 缺得最多的排前面，同缺口按章号', () => {
  const s = sortArcs(list, 'gap')
  assert.deepEqual(
    s.map((i) => i.three.filled),
    [0, 1, 2, 3, 3],
  )
  assert.equal(s[0].char.name, '周岚')
  assert.equal(s[3].char.name, '沈砚', '同缺口时按首现章：沈砚第 1 章在陈九前面')
})

test('sortArcs：按首现 —— 有章的按章号，没章的垫底且保持原顺序', () => {
  const s = sortArcs(list, 'first')
  assert.deepEqual(
    s.map((i) => i.firstChapter ?? 'x'),
    [1, 3, 9, 'x', 'x'],
  )
})

test('groupArcs：排序会带进每个分区', () => {
  const g = groupArcs(list, 'gap')
  const text = g.find((x) => x.key === 'text')!
  assert.deepEqual(
    text.items.map((i) => i.char.name),
    ['顾长风', '沈砚'],
    '缺口 1 > 0 的那条先上',
  )
})

test('sortArcs 不改原数组', () => {
  const before = list.map((i) => i.char.name)
  sortArcs(list, 'role')
  assert.deepEqual(
    list.map((i) => i.char.name),
    before,
  )
})

test('排序选项与提示：三个、文案固定、每个都有说法', () => {
  assert.deepEqual(
    ARC_SORTS.map((s) => s.key),
    ['first', 'role', 'gap'],
  )
  assert.deepEqual(
    ARC_SORTS.map((s) => s.label),
    ['按首现', '按功能位', '按三件套缺口'],
  )
  for (const s of ARC_SORTS) assert.ok(sortHint(s.key).length > 8, s.key)
})
