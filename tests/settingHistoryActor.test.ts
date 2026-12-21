import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db, now } from '../src/db/db'
import { actorsOf, filterByActor, historyOf, recordHistory, type HistoryEntry } from '../src/lib/settingHistory'
import { makeProject } from './support'

/** 第 8 批 #14：历史按人筛 + 并版不能跨人 */

const entry = (at: number, actor: string): HistoryEntry => ({
  id: at,
  at,
  actor,
  action: '修改',
  before: {},
  after: {},
  fields: [],
})

/** 把「当前是谁」换成可写值：currentActor 先读 nf:sync-user */
function asActor(name: string | null) {
  ;(globalThis as unknown as { localStorage: unknown }).localStorage = {
    getItem: (k: string) => (k === 'nf:sync-user' ? name : null),
    setItem: () => {},
    removeItem: () => {},
  }
}

test('actorsOf：按版数降序，同票数按谁最近动手', () => {
  const t = actorsOf([entry(1, '甲'), entry(2, '甲'), entry(3, '乙'), entry(9, '丙')])
  assert.deepEqual(
    t.map((x) => [x.actor, x.n]),
    [
      ['甲', 2],
      ['丙', 1],
      ['乙', 1],
    ],
  )
  assert.equal(t[1].latest, 9)
})

test('actorsOf：actor 为空的行归到「本机」，不产出空名字的筛选项', () => {
  const t = actorsOf([entry(1, ''), entry(2, '本机')])
  assert.deepEqual(
    t.map((x) => [x.actor, x.n]),
    [['本机', 2]],
  )
})

test('filterByActor：空 / all 是全部，指定人是只他', () => {
  const list = [entry(1, '甲'), entry(2, '乙')]
  assert.equal(filterByActor(list, '').length, 2)
  assert.equal(filterByActor(list, null).length, 2)
  assert.equal(filterByActor(list, 'all').length, 2)
  assert.deepEqual(filterByActor(list, '乙').map((x) => x.id), [2])
})

test('并版不跨人：甲改完乙接着改，必须留两版（各自可退）', async () => {
  asActor('甲')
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

  const base = { id: tid, projectId: pid, name: 'v0' }
  await recordHistory('terms', { ...base }, { ...base, name: '甲改的' }, '修改')
  asActor('乙')
  await recordHistory('terms', { ...base, name: '甲改的' }, { ...base, name: '乙改的' }, '修改')

  const hist = await historyOf('terms', tid)
  assert.equal(hist.length, 2)
  assert.deepEqual(
    hist.map((h) => h.actor),
    ['乙', '甲'],
  )
  assert.equal(hist[0].after.name, '乙改的')

  await db.settingHistory.where('projectId').equals(pid).delete()
  await db.terms.where('projectId').equals(pid).delete()
  await db.projects.delete(pid)
})

test('同一个人 2 分钟内改同一批字段仍然并成一版（合并窗口没被改坏）', async () => {
  asActor('甲')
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

  const base = { id: tid, projectId: pid, name: 'v0' }
  await recordHistory('terms', { ...base }, { ...base, name: '第 1 次' }, '修改')
  await recordHistory('terms', { ...base, name: '第 1 次' }, { ...base, name: '第 2 次' }, '修改')

  const hist = await historyOf('terms', tid)
  assert.equal(hist.length, 1)
  assert.equal(hist[0].after.name, '第 2 次')
  // before 仍是最早那次之前：回滚目标不变
  assert.equal(hist[0].before.name, 'v0')

  await db.settingHistory.where('projectId').equals(pid).delete()
  await db.terms.where('projectId').equals(pid).delete()
  await db.projects.delete(pid)
})
