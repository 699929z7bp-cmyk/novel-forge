import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db } from '../src/db/db'
import { BACKUP_APP, LOCAL_ONLY, applyBackup, buildBackup, readBackupFile } from '../src/lib/backup'
import { makeChapter, makeProject } from './support'

test('备份清单覆盖数据库里的每一张表', async () => {
  const payload = await buildBackup()
  // 这条断言就是 P1-B 的护栏：db 里加了表却忘了写进 TABLES，这里立刻红
  assert.deepEqual(
    [...Object.keys(payload.data), ...LOCAL_ONLY].sort(),
    db.tables.map((t) => t.name).sort(),
  )
})

test('快照进得了备份，导入时也会被清掉', async () => {
  const projectId = (await db.projects.add(makeProject())) as number
  const chapterId = (await db.chapters.add(makeChapter(projectId, { index: 1, content: '第一章正文' }))) as number
  await db.snapshots.add({
    projectId,
    chapterId,
    index: 1,
    words: 4,
    content: '旧版正文',
    at: Date.now(),
    reason: '手动保存前',
  })

  const payload = await buildBackup()
  assert.equal((payload.data.snapshots as unknown[]).length, 1, '快照必须出现在备份里')

  // 导入一份「没有快照」的备份：库里残留的旧快照必须被清掉，
  // 否则它会按 chapterId 冒充新库这一章的历史版本
  await applyBackup({ ...payload, data: { ...payload.data, snapshots: [] } })
  assert.equal(await db.snapshots.count(), 0)
})

test('坏备份在清库之前就被拦下', async () => {
  const json = JSON.stringify({ app: BACKUP_APP, version: 1, data: { chapters: {} } })
  const file = new File([json], 'bad.json', { type: 'application/json' })
  await assert.rejects(() => readBackupFile(file), /chapters 不是列表/)
})

test('不是本软件的备份直接拒绝', async () => {
  const file = new File([JSON.stringify({ app: 'other-app', data: {} })], 'x.json')
  await assert.rejects(() => readBackupFile(file), /不是本软件导出的备份文件/)
})

