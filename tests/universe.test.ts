import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { groupByUniverse, booksOf, universeLine, universeHint } from '../src/lib/universe'
import { makeProject } from './support'

const unis = [
  { id: 1, name: '长夜三部曲', note: '世界观：永夜之后', createdAt: 1, updatedAt: 1 },
  { id: 2, name: '星海', note: '', createdAt: 2, updatedAt: 2 },
]

test('书架分组：书按 universeId 归组，没挂的归「未分组」，空书架不占位', () => {
  const p1 = makeProject({ id: 10, title: '夜一', universeId: 1 })
  const p2 = makeProject({ id: 11, title: '夜二', universeId: 1 })
  const p3 = makeProject({ id: 12, title: '孤本', universeId: null })
  const groups = groupByUniverse([p1, p2, p3], unis)
  assert.deepEqual(groups.map((g) => g.label), ['长夜三部曲', '未分组'])
  assert.deepEqual(groups[0].rows.map((p) => p.title), ['夜一', '夜二'])
  assert.deepEqual(groups[1].rows.map((p) => p.title), ['孤本'])
  assert.ok(!groups.some((g) => g.label === '星海'), '没书的书架不显示')
})

test('书架分组：key 带前缀，不与状态分组撞', () => {
  const p = makeProject({ id: 10, universeId: 1 })
  const groups = groupByUniverse([p], unis)
  assert.equal(groups[0].key, 'u:长夜三部曲')
})

test('书架分组：宇宙名去重 / 空名不过滤出错', () => {
  const p = makeProject({ id: 10, universeId: 1 })
  const groups = groupByUniverse([p], [
    { id: 1, name: '  长夜  ', note: '', createdAt: 1, updatedAt: 1 },
    { id: 3, name: '', note: '', createdAt: 1, updatedAt: 1 },
  ])
  assert.equal(groups.length, 1)
  assert.equal(groups[0].label, '  长夜  ', '原样用名字，truncate 交给 UI')
})

test('书架分组：现有 booksOf / universeLine / universeHint 仍可用', () => {
  const p = makeProject({ id: 10, title: '夜一', universeId: 1 })
  const books = booksOf([p], 1, () => 20000)
  assert.equal(books.length, 1)
  assert.match(universeLine(unis[0], books), /2 万|1 本/)
  assert.ok(universeHint(books, '').includes('系列至少要两本'))
})
