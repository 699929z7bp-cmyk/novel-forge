import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db } from '../src/db/db'
import { listSnapshots, snapshotChapter } from '../src/lib/snapshots'
import { snapshotPlan, listPlanHistory } from '../src/lib/planHistory'
import { extractPlan } from '../src/lib/planHistory'
import { makeChapter } from './support'

test('P0：正文历史不返回细纲快照（点恢复不会把正文换成目标/冲突摘要）', async () => {
  const ch = makeChapter(999, { index: 77, title: '审查用章' })
  const id = (await db.chapters.add(ch)) as number
  try {
    await snapshotChapter({ id, projectId: 999, index: 77 }, '这里是整整一章的正文内容。', '手动保存前')
    await snapshotPlan({ id, projectId: 999, index: 77 }, extractPlan({ ...ch, goal: '目标甲', conflict: '冲突乙' }), '打开历史前')
    const body = await listSnapshots(id)
    assert.equal(body.length, 1)
    assert.equal(body[0].kind, undefined)
    assert.ok(body[0].content.includes('整整一章'))
    const plans = await listPlanHistory(id)
    assert.equal(plans.length, 1)
    assert.equal(plans[0].kind, 'plan')
  } finally {
    await db.chapters.delete(id)
    const all = await db.snapshots.where('chapterId').equals(id).toArray()
    await db.snapshots.bulkDelete(all.map((s) => s.id!))
  }
})

test('P0：正文快照的去重基准只看正文版，不被细纲摘要顶掉', async () => {
  const ch = makeChapter(998, { index: 78 })
  const id = (await db.chapters.add(ch)) as number
  try {
    // 细纲摘要版最新；正文快照内容与之不同，仍应正常存下
    await snapshotPlan({ id, projectId: 998, index: 78 }, extractPlan({ ...ch, goal: '摘要' }), '手动')
    const saved = await snapshotChapter({ id, projectId: 998, index: 78 }, '正文内容甲', '手动保存前')
    assert.equal(saved, true)
    // 同内容再存一次应幂等（仍只比正文版）
    const again = await snapshotChapter({ id, projectId: 998, index: 78 }, '正文内容甲', '手动保存前')
    assert.equal(again, false)
    assert.equal((await listSnapshots(id)).length, 1)
  } finally {
    await db.chapters.delete(id)
    const all = await db.snapshots.where('chapterId').equals(id).toArray()
    await db.snapshots.bulkDelete(all.map((s) => s.id!))
  }
})
