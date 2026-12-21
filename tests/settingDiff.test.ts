import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { diffCount, diffLabel, diffLines } from '../src/lib/settingDiff'

/** U-8：历史左右对照只列变了的字段 */

test('U-8 只列变了的字段，顺序跟历史里记的一致', () => {
  const lines = diffLines(
    { name: '青云宗', definition: '旧定义', note: '备注没动' },
    { name: '青云门', definition: '旧定义', note: '备注没动' },
    ['definition', 'name'],
  )
  assert.deepEqual(lines.map((l) => l.key), ['name'], 'definition 没变就不出现')
  assert.deepEqual(lines[0], { key: 'name', label: '名字', before: '青云宗', after: '青云门', kind: 'changed' })
})

test('U-8 新填的标 added，清空的标 removed', () => {
  const a = diffLines({ name: 'x', revealVolume: null }, { name: 'x', revealVolume: 3 }, ['revealVolume'])
  assert.equal(a[0].kind, 'added')
  assert.equal(a[0].before, '')
  assert.equal(a[0].after, '3')

  const b = diffLines({ name: 'x', definition: '有内容' }, { name: 'x', definition: '' }, ['definition'])
  assert.equal(b[0].kind, 'removed')
})

test('U-8 数组按「、」拼；空数组算空', () => {
  const lines = diffLines({ allies: [] }, { allies: ['天音阁', '血刀门'] }, ['allies'])
  assert.equal(lines[0].before, '')
  assert.equal(lines[0].after, '天音阁、血刀门')
  assert.equal(lines[0].label, '盟友')
})

test('U-8 布尔显示成是/否', () => {
  const lines = diffLines({ pinned: false }, { pinned: true }, ['pinned'])
  assert.deepEqual([lines[0].before, lines[0].after], ['否', '是'])
})

test('U-8 噪音字段永远不进 diff', () => {
  const lines = diffLines({ updatedAt: 1, gid: 'a', id: 1, name: 'x' }, { updatedAt: 2, gid: 'b', id: 1, name: 'x' }, [])
  assert.deepEqual(lines, [])
})

test('U-8 长文本截断，不撑破两栏', () => {
  const long = '很长'.repeat(200)
  const lines = diffLines({ definition: '' }, { definition: long }, ['definition'])
  assert.ok(lines[0].after.length <= 161)
  assert.ok(lines[0].after.endsWith('…'))
})

test('U-8 字段标签有中文就翻，没有就用 key', () => {
  assert.equal(diffLabel('definition'), '定义')
  assert.equal(diffLabel('growthPath'), '成长路径')
  assert.equal(diffLabel('weirdField'), 'weirdField')
})

test('U-8 计数就是行数', () => {
  const lines = diffLines({ a: 1, b: 2 }, { a: 9, b: 8 }, ['a', 'b'])
  assert.equal(diffCount(lines), 2)
})
