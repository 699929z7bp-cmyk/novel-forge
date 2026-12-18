import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { extractPlan, listPlanHistory, snapshotPlan, ensureBaselineSnapshot, PLAN_SNAPSHOT_KEEP } from '../src/lib/planHistory'
import { db } from '../src/db/db'
import type { ChapterRow, PlanSnapshotFields } from '../src/db/types'

const chapter = (id: number): ChapterRow => ({
  id, projectId: 1, index: id, gid: `g${id}`,
  title: `第${id}章`, goal: `目标${id}`, conflict: `冲突${id}`,
  hookType: '悬念', pleasureType: '升级', characterIds: [1, 2],
  wordTarget: 2500, content: '', status: 'draft', storyDay: id,
  createdAt: 1000, updatedAt: 1000,
})

const fields = (goal: string): PlanSnapshotFields => ({
  ...extractPlan(chapter(1)), goal,
})

test('extractPlan 抽出规划字段，带默认兜底', () => {
  const p = extractPlan(chapter(3))
  assert.equal(p.title, '第3章')
  assert.equal(p.goal, '目标3')
  assert.deepEqual(p.characterIds, [1, 2])
  assert.equal(p.storyDay, 3)
  // 缺字段兜底
  const sparse = extractPlan({ goal: 'x' })
  assert.equal(sparse.hookType, '')
  assert.deepEqual(sparse.characterIds, [])
  assert.equal(sparse.storyDay, null)
})

test('snapshotPlan 存一版，listPlanHistory 只读细纲快照', async () => {
  const c = chapter(1)
  await db.snapshots.clear()
  assert.equal(await snapshotPlan(c, fields('目标A'), '打开历史前'), true)
  const list = await listPlanHistory(1)
  assert.equal(list.length, 1)
  assert.equal(list[0].kind, 'plan')
  assert.equal(list[0].plan?.goal, '目标A')

  // 正文快照（无 kind）不该混进来
  await db.snapshots.add({ projectId: 1, chapterId: 1, index: 1, words: 5, content: '正文', at: Date.now(), reason: '手动保存前' })
  assert.equal((await listPlanHistory(1)).length, 1)
})

test('snapshotPlan 与最新一版相同则不重复存（幂等）', async () => {
  const c = chapter(2)
  await db.snapshots.clear()
  await snapshotPlan(c, fields('目标X'), '打开历史前')
  assert.equal(await snapshotPlan(c, fields('目标X'), '手动留版'), false)
  assert.equal((await listPlanHistory(2)).length, 1)
  // 内容变了才存新版本
  assert.equal(await snapshotPlan(c, fields('目标Y'), '手动留版'), true)
  assert.equal((await listPlanHistory(2)).length, 2)
})

test('ensureBaselineSnapshot 当前与最新不同才补一版', async () => {
  const c = chapter(3)
  await db.snapshots.clear()
  await ensureBaselineSnapshot(c, fields('原始'))
  await ensureBaselineSnapshot(c, fields('原始'))
  assert.equal((await listPlanHistory(3)).length, 1)
  await ensureBaselineSnapshot(c, fields('改过了'))
  assert.equal((await listPlanHistory(3)).length, 2)
  assert.equal((await listPlanHistory(3))[0].plan?.goal, '改过了')
})

test('历史按章隔离，上限裁剪到 PLAN_SNAPSHOT_KEEP', async () => {
  await db.snapshots.clear()
  for (let i = 1; i <= 3; i++) await snapshotPlan(chapter(9), fields(`目标${i}`), '手动留版')
  assert.equal((await listPlanHistory(9)).length, 3)
  assert.equal((await listPlanHistory(8)).length, 0)

  for (let i = 0; i < PLAN_SNAPSHOT_KEEP + 5; i++) {
    await snapshotPlan(chapter(7), fields(`v${i}`), '手动留版')
  }
  assert.equal((await listPlanHistory(7)).length, PLAN_SNAPSHOT_KEEP)
})
