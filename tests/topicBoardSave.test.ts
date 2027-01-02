import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db } from '../src/db/db'
import { saveTopicBoard } from '../src/lib/topicBoardSave'
import { emptyBoard } from '../src/lib/topicBoard'

/** P3-2：老项目里的旧四环分数（rings）不再被新代码覆盖 */
test('市场证据写入：只动 scans / risks，旧 rings 原样留着', async () => {
  const projectId = 99001
  await db.topicBoards.put({
    projectId,
    rings: { topic: 18, selling: 20, competition: 12, compliance: 25 },
    scans: [],
    risks: [],
    updatedAt: 1,
  })
  const next = {
    ...emptyBoard(projectId),
    scans: [{ platform: '番茄', genre: '悬疑', book: '规则怪谈·写字楼', point: '', hook: '', pace: '' }],
    risks: ['开局拖沓'],
  }
  await saveTopicBoard(projectId, next)
  const row = await db.topicBoards.get(projectId)
  assert.deepEqual(row?.rings, { topic: 18, selling: 20, competition: 12, compliance: 25 }, 'rings 不许被覆盖')
  assert.equal(row?.scans[0]?.book, '规则怪谈·写字楼')
  assert.deepEqual(row?.risks, ['开局拖沓'])
  assert.ok((row?.updatedAt ?? 0) > 1, 'updatedAt 要跟着刷新')
})

test('市场证据写入：行还不存在时整行落库，不留空壳', async () => {
  const projectId = 99002
  const next = { ...emptyBoard(projectId), risks: ['题材已过时'] }
  await saveTopicBoard(projectId, next)
  const row = await db.topicBoards.get(projectId)
  assert.deepEqual(row?.risks, ['题材已过时'])
  assert.ok(Array.isArray(row?.scans), 'scans 要给数组，不能是 undefined')
})
