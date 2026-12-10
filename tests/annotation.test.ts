import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { anchorAlive, relocateAnchor } from '../src/lib/annotation'

test('锚点在位：原偏移区间文字等于锚点原文', () => {
  const alive = anchorAlive('少年握紧破钟，翻身跃下高台', { start: 2, end: 4, anchor: '握紧' })
  assert.equal(alive, true)
})

test('锚点漂移：正文改动后原区间文字对不上', () => {
  const alive = anchorAlive('他把破钟放下，转身走回屋里', { start: 2, end: 4, anchor: '握紧' })
  assert.equal(alive, false)
})

test('relocateAnchor：漂移后按原文重新命中区间', () => {
  const rel = relocateAnchor('他把破钟放下，转身走回屋里', '破钟')
  assert.deepEqual(rel, { start: 2, end: 4 })
})

test('relocateAnchor：找不到返回 null', () => {
  assert.equal(relocateAnchor('没有这段', '破钟'), null)
  assert.equal(relocateAnchor('正文', ''), null)
})