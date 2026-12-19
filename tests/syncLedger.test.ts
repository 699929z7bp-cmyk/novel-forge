import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db } from '../src/db/db'
import { hasAction, planBatch, appendLedger, listLedger, resolveAll, markResolved } from '../src/lib/syncLedger'
import type { SyncLedgerRow, LedgerMerge } from '../src/db/types'

const base = (over: Partial<SyncLedgerRow> = {}): SyncLedgerRow => ({
  projectId: 1,
  kind: 'push',
  pushed: 0,
  pulled: 0,
  removed: 0,
  blocked: 0,
  archived: 0,
  truncated: false,
  merges: [],
  resolved: false,
  at: Date.now(),
  ...over,
})

test('空转不入账：全 0 且无冲突的轮次被过滤', () => {
  assert.equal(hasAction({ projectId: 1, kind: 'push', pushed: 0, pulled: 0, removed: 0, blocked: 0, archived: 0, truncated: false, merges: [] }), false)
  assert.equal(hasAction({ projectId: 1, kind: 'push', pushed: 1, pulled: 0, removed: 0, blocked: 0, archived: 0, truncated: false, merges: [] }), true)
  assert.equal(hasAction({ projectId: 1, kind: 'pull', pushed: 0, pulled: 0, removed: 0, blocked: 0, archived: 2, truncated: false, merges: [] }), true)
  assert.equal(hasAction({ projectId: 1, kind: 'pull', pushed: 0, pulled: 0, removed: 0, blocked: 0, archived: 0, truncated: true, merges: [] }), true)
})

test('批量决策：50 处冲突一次分好，保留本机只挑带 local 的 direction', () => {
  const merges: LedgerMerge[] = Array.from({ length: 50 }, (_, i) =>
    i % 2 === 0
      ? { tbl: 'direction', gid: `d${i}`, sections: ['goal'], local: { goal: `本机第${i}版` } }
      : { tbl: 'chapters', gid: `c${i}`, sections: ['content'] },
  )
  const row = base({ merges })

  const keep = planBatch([row], 'keep')
  assert.equal(keep.keepLocal.length, 25, '25 处 direction 冲突可保留本机')
  assert.equal(keep.adoptCloud, 25, '25 处章节冲突走采用云端')
  assert.deepEqual(keep.keepLocal[0].patch, { goal: '本机第0版' })

  const cloud = planBatch([row], 'cloud')
  assert.equal(cloud.keepLocal.length, 0, '全采用云端时不写回本机')
  assert.equal(cloud.adoptCloud, 50, '50 处一次全部计入采用')

  // 已处置的不重复处理
  assert.equal(planBatch([base({ merges, resolved: true })], 'keep').keepLocal.length, 0)
})

test('账本写入 / 查询 / 批量标记已处置', async () => {
  await db.syncLedger.clear()
  // 空转不入账
  await appendLedger(1, 'push', { pushed: 0 })
  assert.equal((await listLedger()).length, 0)
  // 有动作的两笔
  await appendLedger(1, 'push', { pushed: 3, merges: [{ tbl: 'chapters', gid: 'x', sections: ['content'] }] })
  await appendLedger(2, 'pull', { pulled: 5, archived: 1 })
  const rows = await listLedger()
  assert.equal(rows.length, 2)
  assert.equal(rows[0].kind, 'pull', '按时间倒序，后写的在前')
  assert.equal(rows[1].kind, 'push')

  const n = await resolveAll(1)
  assert.equal(n, 1, '只处置项目 1 的 1 处冲突')
  assert.equal((await listLedger(1))[0].resolved, true)
  assert.equal((await listLedger(2))[0].resolved, false, '另一本书不受影响')

  await db.syncLedger.clear()
})
