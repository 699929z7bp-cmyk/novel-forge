import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db, now } from '../src/db/db'
import { HISTORY_LIMIT, changedFields, historyOf, recordHistory, rollbackTo } from '../src/lib/settingHistory'
import { makeProject } from './support'

test('历史：只记字段真的变了的版本，updatedAt 不算', () => {
  assert.deepEqual(changedFields({ name: 'a', updatedAt: 1 }, { name: 'a', updatedAt: 2 }), [])
  assert.deepEqual(changedFields({ name: 'a' }, { name: 'b' }), ['name'])
  assert.deepEqual(changedFields({}, { name: 'a' }), ['name'])
})

test('历史：留最近 20 版，最老的被删掉', async () => {
  const pid = (await db.projects.add(makeProject())) as number
  const tid = (await db.terms.add({
    projectId: pid,
    name: 'v0',
    type: '地名',
    definition: '',
    firstChapter: null,
    createdAt: now(),
    updatedAt: now(),
  })) as number

  for (let i = 1; i <= HISTORY_LIMIT + 5; i++) {
    await recordHistory('terms', { id: tid, projectId: pid, name: `v${i - 1}` }, { id: tid, projectId: pid, name: `v${i}` }, '修改')
  }
  const hist = await historyOf('terms', tid)
  assert.equal(hist.length, HISTORY_LIMIT)
  // 倒序：最新一版是 v25 → v24
  assert.equal(hist[0].after.name, `v${HISTORY_LIMIT + 5}`)
  assert.deepEqual(hist[0].fields, ['name'])

  await db.settingHistory.where('projectId').equals(pid).delete()
  await db.terms.where('projectId').equals(pid).delete()
  await db.projects.delete(pid)
})

test('历史：回滚把整行写回上一版，并留下一条可再回滚的记录', async () => {
  const pid = (await db.projects.add(makeProject())) as number
  const tid = (await db.terms.add({
    projectId: pid,
    name: '青云宗',
    type: '组织',
    definition: '东域第一大宗',
    firstChapter: null,
    createdAt: now(),
    updatedAt: now(),
  })) as number

  const before = { ...(await db.terms.get(tid))! }
  const after = { ...before, name: '青云剑宗', definition: '改坏了' }
  await db.terms.update(tid, { name: '青云剑宗', definition: '改坏了' })
  await recordHistory('terms', before as unknown as Record<string, unknown>, after as unknown as Record<string, unknown>, '修改')

  const hist = await historyOf('terms', tid)
  assert.equal(hist.length, 1)

  const ok = await rollbackTo(hist[0].id, 'terms')
  assert.equal(ok, true)
  const row = await db.terms.get(tid)
  assert.equal(row?.name, '青云宗')
  assert.equal(row?.definition, '东域第一大宗')

  const after2 = await historyOf('terms', tid)
  assert.equal(after2.length, 2, '回滚本身也记一版')
  assert.equal(after2[0].action, '回滚')

  await db.settingHistory.where('projectId').equals(pid).delete()
  await db.terms.where('projectId').equals(pid).delete()
  await db.projects.delete(pid)
})

test('历史：回滚一个不存在的版本返回 false，不写库', async () => {
  assert.equal(await rollbackTo(999999, 'terms'), false)
})
