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


test('超长书整库往返：导出再回灌，项目 / 章节 / 正文一致', async () => {
  const p1 = (await db.projects.add(makeProject({ title: '甲' }))) as number
  const p2 = (await db.projects.add(makeProject({ title: '乙' }))) as number
  const big = '正'.repeat(2000)
  for (let i = 1; i <= 12; i++) await db.chapters.add(makeChapter(p1, { index: i, content: big }))
  for (let i = 1; i <= 5; i++) await db.chapters.add(makeChapter(p2, { index: i, content: '短章' }))

  const before = await buildBackup()

  // 先把库清空，模拟换到一台空机器
  const empty = { app: BACKUP_APP, version: 1, exportedAt: new Date().toISOString(), data: Object.fromEntries(Object.keys(before.data).map((k) => [k, []])) }
  await applyBackup(empty)
  assert.equal(await db.projects.count(), 0)

  // 再从备份整库回灌
  await applyBackup(before)
  assert.equal(await db.projects.count(), (before.data.projects as unknown[]).length)
  const chapters = await db.chapters.toArray()
  assert.equal(chapters.length, (before.data.chapters as unknown[]).length)
  const p1chap = chapters.filter((c) => c.projectId === p1)
  assert.equal(p1chap.length, 12)
  assert.ok(p1chap.every((c) => c.content === big))
})

test('本机独有表（待推队列 / 同步水位 / 快照库）不进备份', async () => {
  const payload = await buildBackup()
  for (const k of LOCAL_ONLY) {
    assert.equal(k in payload.data, false, `${k} 不该进备份包`)
  }
})