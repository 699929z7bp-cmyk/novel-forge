import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { middleEllipsis, nameUnits, nodeFitSize, nodeLabel, nodeRadius } from '../src/lib/graphLabel'

/**
 * 关系图上的名字（B8，C-P1-3）。
 * 上一版是 `name.slice(0, 4)`：名字太长的和名字同前缀的，全被压成同一个标签。
 */

test('nameUnits：中文 1 个字宽，数字/西文窄一半', () => {
  assert.equal(nameUnits('沈砚'), 2)
  assert.equal(nameUnits('人物02'), 3.16)
  assert.ok(Math.abs(nameUnits('Alice') - (0.62 + 0.58 * 4)) < 1e-9)
  assert.equal(nameUnits(''), 0)
})

test('nodeRadius：名字长就把圆抬一点，但有上限（环上不能互相压）', () => {
  assert.equal(nodeRadius(3, 2), 24, '人少用基准 24')
  assert.equal(nodeRadius(10, 2), 17, '人多基准 17，名字短不抬')
  assert.ok(nodeRadius(30, 4) > 17, '4 个字在 30 人的图里要抬')
  assert.equal(nodeRadius(30, 20), 27, '再长也最多 +10')
})

test('nodeLabel：四个字在 30 人的图里能整名放下（旧版会截成「人物0」）', () => {
  const r = nodeRadius(30, 4)
  const a = nodeLabel('人物02', r)
  const b = nodeLabel('人物12', r)
  assert.equal(a.label, '人物02')
  assert.equal(b.label, '人物12')
  assert.notEqual(a.label, b.label, '同前缀的人必须能分开')
  assert.equal(a.truncated, false)
  assert.ok(a.size >= 9, `字号要看得清，实得 ${a.size}`)
})

test('nodeLabel：五个字也优先整名，靠缩字号换空间', () => {
  const r = nodeRadius(30, 5)
  const n = nodeLabel('欧阳慕容雪', r)
  assert.equal(n.label, '欧阳慕容雪')
  assert.equal(n.truncated, false)
  assert.ok(n.size < 12 && n.size >= 7, `字号要落在阶梯里，实得 ${n.size}`)
})

test('nodeLabel：真的放不下才截，且中间省略 —— 保住头也保住尾', () => {
  const n = nodeLabel('欧阳慕容长歌雪', 17)
  assert.equal(n.truncated, true)
  assert.match(n.label, /…/)
  assert.ok(n.label.startsWith('欧'), n.label)
  assert.ok(n.label.endsWith('雪'), n.label)
})

test('middleEllipsis：room 边界', () => {
  assert.equal(middleEllipsis('慕容长歌', 4), '慕容长歌', '放得下就原样返回')
  assert.equal(middleEllipsis('慕容长歌', 3), '慕…歌')
  assert.equal(middleEllipsis('慕容长歌', 2), '慕…')
})

test('nodeLabel：空名字不画字，也不报错', () => {
  assert.deepEqual(nodeLabel('   ', 20), { label: '', size: 12, truncated: false })
})

test('nodeFitSize：圆越大，能用的字号越大', () => {
  const small = nodeFitSize('慕容长歌', 17)!
  const big = nodeFitSize('慕容长歌', 27)!
  assert.ok(big > small, `${big} 应大于 ${small}`)
  assert.equal(nodeFitSize('慕容长歌', 4), null, '圆小到装不下任何字号时返回 null')
})
