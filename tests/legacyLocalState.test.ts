import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db } from '../src/db/db'
import { migrateLegacyLocalState, readStringList } from '../src/lib/legacyLocalState'
import { makeProject } from './support'

const LABELS = new Map<string, string>([
  ['主线是否闭合（所有伏笔回收了吗）', 'plot-closed'],
  ['结局是否兑现了开篇的承诺', 'promise-paid'],
])

test('readStringList：坏 JSON / 非数组 / 非字符串都当没写过，重复去重', () => {
  localStorage.setItem('t:a', '{not json')
  localStorage.setItem('t:b', JSON.stringify({ x: 1 }))
  localStorage.setItem('t:c', JSON.stringify(['x', 'x', 3, null, '  ', 'y']))
  assert.deepEqual(readStringList('t:a'), [])
  assert.deepEqual(readStringList('t:b'), [])
  assert.deepEqual(readStringList('t:c'), ['x', 'y'])
  assert.deepEqual(readStringList('t:none'), [])
})

test('搬家：老键的文案映射成稳定 key，写进项目行并删掉旧键', async () => {
  const id = await db.projects.add(makeProject())
  localStorage.setItem('novel-forge-checklist-' + id, JSON.stringify(['结局是否兑现了开篇的承诺']))
  localStorage.setItem('nf:style-adopted-' + id, JSON.stringify(['open-short', 'open-short']))

  const before = await db.projects.get(id)
  assert.equal(await migrateLegacyLocalState(before!, LABELS), true)

  const after = await db.projects.get(id)
  assert.deepEqual(after!.revisionChecks, ['promise-paid'])
  assert.deepEqual(after!.styleAdopted, ['open-short'])
  assert.equal(localStorage.getItem('novel-forge-checklist-' + id), null)
  assert.equal(localStorage.getItem('nf:style-adopted-' + id), null)
})

test('搬家只做一次：字段已有值就不再读旧键，也不改 updatedAt', async () => {
  const id = await db.projects.add(makeProject())
  localStorage.setItem('nf:checklist-' + id, JSON.stringify(['plot-closed']))
  localStorage.setItem('nf:style-adopted-' + id, JSON.stringify(['a']))

  const first = await db.projects.get(id)
  await migrateLegacyLocalState(first!, LABELS)

  // 用户在别处又勾了两条，同时旧键被别的窗口写回来
  await db.projects.update(id, { revisionChecks: ['plot-closed', 'promise-paid'], updatedAt: 1000 })
  localStorage.setItem('nf:checklist-' + id, JSON.stringify(['plot-closed']))
  const second = await db.projects.get(id)
  assert.equal(await migrateLegacyLocalState(second!, LABELS), false)

  const after = await db.projects.get(id)
  assert.deepEqual(after!.revisionChecks, ['plot-closed', 'promise-paid'])
  assert.equal(after!.updatedAt, 1000)
  localStorage.removeItem('nf:checklist-' + id)
})

test('没有旧数据也照样把字段落成空数组，之后就再不用读本机', async () => {
  const id = await db.projects.add(makeProject())
  const row = await db.projects.get(id)
  assert.equal(await migrateLegacyLocalState(row!, LABELS), true)
  const after = await db.projects.get(id)
  assert.deepEqual(after!.revisionChecks, [])
  assert.deepEqual(after!.styleAdopted, [])
  assert.equal(await migrateLegacyLocalState(after!, LABELS), false)
})
