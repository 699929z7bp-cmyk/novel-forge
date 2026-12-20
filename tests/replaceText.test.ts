import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { nextHit, replaceAllIn, replaceAt } from '../src/lib/replaceText'

test('全部替换：计数与结果都对', () => {
  const r = replaceAllIn('林轩走进院子，林轩看见林轩。', '林轩', '林霄')
  assert.equal(r.count, 3)
  assert.equal(r.text, '林霄走进院子，林霄看见林霄。')
})

test('全部替换：没有命中就不动文本', () => {
  const r = replaceAllIn('无关正文', '林轩', '林霄')
  assert.equal(r.count, 0)
  assert.equal(r.text, '无关正文')
  assert.equal(r.lastAt, -1)
})

test('全部替换：空词不能当「到处都匹配」', () => {
  const r = replaceAllIn('正文', '', 'x')
  assert.equal(r.count, 0)
  assert.equal(r.text, '正文')
})

test('全部替换：替换串里含原词也不会把词越拉越长', () => {
  // 「林轩」→「林轩宇」：如果从替换串起点继续找，会一直在自己写进去的字里命中
  const r = replaceAllIn('林轩和林轩', '林轩', '林轩宇')
  assert.equal(r.count, 2)
  assert.equal(r.text, '林轩宇和林轩宇')
})

test('全部替换：重叠命中共用字符只算一处', () => {
  const r = replaceAllIn('aaaa', 'aa', 'b')
  assert.equal(r.count, 2)
  assert.equal(r.text, 'bb')
})

test('全部替换：删词（替换成空串）', () => {
  const r = replaceAllIn('甲林轩乙林轩丙', '林轩', '')
  assert.equal(r.count, 2)
  assert.equal(r.text, '甲乙丙')
})

test('单处替换：位置不对就一步都不改', () => {
  const t = '林轩走进院子'
  assert.deepEqual(replaceAt(t, 0, '林轩', '林霄'), { text: '林霄走进院子', count: 1, lastAt: 2 })
  assert.equal(replaceAt(t, 1, '林轩', '林霄').count, 0)
  assert.equal(replaceAt(t, -1, '林轩', '林霄').text, t)
  assert.equal(replaceAt(t, 0, '', 'x').count, 0)
})

test('单处替换：lastAt 是替换串之后，下一处从这里找', () => {
  const out = replaceAt('林轩和林轩', 0, '林轩', '林轩宇')
  assert.equal(out.text, '林轩宇和林轩')
  assert.equal(nextHit(out.text, '林轩', out.lastAt), 4) // 跳过自己刚写的「林轩」（下标 0–1）
})

test('下一处：找不到返回 -1，负起点当 0', () => {
  assert.equal(nextHit('abc', 'z', 0), -1)
  assert.equal(nextHit('abcabc', 'abc', -5), 0)
  assert.equal(nextHit('abcabc', 'abc', 1), 3)
  assert.equal(nextHit('abc', '', 0), -1)
})
