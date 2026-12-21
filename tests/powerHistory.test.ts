/**
 * 力量体系的历史（P0-3）：这张表主键是 projectId、没有 id，
 * 记录时拿 projectId 当 rowId 垫一个 id，回滚时再摘掉 —— 守的就是这个垫片没写坏。
 */
import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db, now } from '../src/db/db'
import { historyOf, recordHistory } from '../src/lib/settingHistory'
import { makeProject } from './support'

const tierRow = (projectId: number, over: Record<string, unknown> = {}) => ({
  projectId,
  tiers: [{ name: '炼气', mark: '', condition: '' }],
  advance: '',
  jumpRule: '',
  ceiling: '',
  relation: '',
  createdAt: now(),
  updatedAt: now(),
  ...over,
})

test('力量体系：改一级留一版，rowId 用 projectId', async () => {
  const pid = (await db.projects.add(makeProject())) as number
  const before = tierRow(pid)
  await db.powerSystems.put(before as never)
  const after = { ...before, tiers: [...before.tiers, { name: '筑基', mark: '', condition: '' }] }

  // 与 SettingPage 的 recordPowerHistory 同一口径
  await recordHistory(
    'powerSystems',
    { ...before, id: pid } as unknown as Record<string, unknown>,
    { ...after, id: pid } as unknown as Record<string, unknown>,
    '修改',
  )

  const hist = await historyOf('powerSystems', pid)
  assert.equal(hist.length, 1, '改了一级就该有一版')
  assert.deepEqual(hist[0].fields, ['tiers'])
  assert.equal((hist[0].before.tiers as unknown[]).length, 1, 'before 是改之前那一版')
  assert.equal((hist[0].after.tiers as unknown[]).length, 2)

  await db.settingHistory.where('projectId').equals(pid).delete()
  await db.powerSystems.delete(pid)
  await db.projects.delete(pid)
})

test('力量体系：内容没变不留版本（只动 updatedAt 不算改）', async () => {
  const pid = (await db.projects.add(makeProject())) as number
  const before = tierRow(pid)
  await db.powerSystems.put(before as never)
  await recordHistory(
    'powerSystems',
    { ...before, id: pid } as unknown as Record<string, unknown>,
    { ...before, updatedAt: now(), id: pid } as unknown as Record<string, unknown>,
    '修改',
  )
  assert.equal((await historyOf('powerSystems', pid)).length, 0)

  await db.settingHistory.where('projectId').equals(pid).delete()
  await db.powerSystems.delete(pid)
  await db.projects.delete(pid)
})

test('力量体系：回滚某版能把整行写回去（含等级表）', async () => {
  const pid = (await db.projects.add(makeProject())) as number
  const v1 = tierRow(pid)
  await db.powerSystems.put(v1 as never)
  const v2 = { ...v1, tiers: [...v1.tiers, { name: '筑基', mark: '', condition: '' }], ceiling: '元婴' }
  await db.powerSystems.put(v2 as never)
  await recordHistory(
    'powerSystems',
    { ...v1, id: pid } as unknown as Record<string, unknown>,
    { ...v2, id: pid } as unknown as Record<string, unknown>,
    '修改',
  )

  const hist = await historyOf('powerSystems', pid)
  const target = { ...hist[0].before } as Record<string, unknown>
  delete target.id
  // 与 SettingPage.restoreTierVersion 同一写法
  await db.powerSystems.put({ ...(target as never), projectId: pid, updatedAt: now() })

  const back = await db.powerSystems.get(pid)
  assert.equal((back?.tiers as unknown[]).length, 1)
  assert.equal(back?.ceiling, '')
  assert.equal('id' in (back as object), false, '回滚后库里不许留下垫片 id')

  await db.settingHistory.where('projectId').equals(pid).delete()
  await db.powerSystems.delete(pid)
  await db.projects.delete(pid)
})
