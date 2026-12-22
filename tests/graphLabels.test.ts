import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { estimateTextWidth, nodeBoxes, pickEdgeLabels } from '../src/lib/graphLabels'

/** L / 边标签避让：画不下就不画字，别叠成一团 */

test('estimateTextWidth：中文比拉丁宽', () => {
  assert.ok(estimateTextWidth('盟友') > estimateTextWidth('ab'))
  assert.equal(estimateTextWidth(''), 0)
})

test('nodeBoxes：圆和名字各占一块', () => {
  const boxes = nodeBoxes([{ x: 100, y: 100, r: 10, name: '顾长风' }])
  assert.equal(boxes.length, 2)
  assert.ok(boxes[0].w > 0 && boxes[0].h > 0)
})

test('标签压到节点：不画', () => {
  const kept = pickEdgeLabels(
    [{ id: 1, text: '盟友 · 第7章', x: 100, y: 100 }],
    [{ x: 100, y: 100, r: 12, name: '' }],
  )
  assert.deepEqual([...kept], [])
})

test('标签互相压：先来的留下，后来的让路', () => {
  const kept = pickEdgeLabels(
    [
      { id: 5, text: '敌对 · 第5章', x: 300, y: 300 },
      { id: 6, text: '盟友 · 第6章', x: 304, y: 302 },
    ],
    [],
  )
  assert.deepEqual([...kept], [5])
})

test('离得远就都画', () => {
  const kept = pickEdgeLabels(
    [
      { id: 1, text: '盟友 · 第2章', x: 100, y: 100 },
      { id: 2, text: '敌对 · 第9章', x: 400, y: 300 },
    ],
    [{ x: 250, y: 200, r: 20, name: '沈砚' }],
  )
  assert.deepEqual([...kept], [1, 2])
})

test('空文字的边不占位（旧数据没有 type 也不吃名额）', () => {
  const kept = pickEdgeLabels(
    [
      { id: 1, text: '   ', x: 10, y: 10 },
      { id: 2, text: '盟友', x: 10, y: 10 },
    ],
    [],
  )
  assert.deepEqual([...kept], [2])
})

test('名字长的节点占地更宽：贴着它的标签会被挡掉', () => {
  const near = { x: 200, y: 200, r: 10 }
  const kept = pickEdgeLabels(
    [{ id: 9, text: '盟友', x: 200, y: 232 }],
    [{ ...near, name: 'yalin·阿依努尔·买买提' }],
  )
  assert.deepEqual([...kept], [])
})
