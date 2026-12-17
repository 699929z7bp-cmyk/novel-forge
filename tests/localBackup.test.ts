import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db } from '../src/db/db'
import { dayKeyOf, ensureDailyBackup, listLocalBackups } from '../src/lib/localBackup'
import { makeChapter, makeProject } from './support'

test('凌晨 0:30 算当天，不因为时区退回前一天', () => {
  const lateNight = new Date(2026, 11, 15, 0, 30, 0)
  assert.equal(dayKeyOf(lateNight), '2026-12-15')
  // 东八区下 toISOString 会把它算成 12-14；本地日期键必须不受这个影响
  const iso = lateNight.toISOString().slice(0, 10)
  if (lateNight.getTimezoneOffset() < 0) assert.equal(iso, '2026-12-14')
})

test('同一天反复进应用，只留一份快照', async () => {
  await db.localBackups.clear()
  await db.projects.add(makeProject({ title: '快照去重' }))
  const p = (await db.projects.toArray())[0]
  await db.chapters.add(makeChapter(p.id!, { index: 1, content: '第一章' }))

  await ensureDailyBackup()
  await ensureDailyBackup()
  // 并发也不行：StrictMode 会双执行，两个任务同时进
  await Promise.all([ensureDailyBackup(), ensureDailyBackup()])

  const rows = await listLocalBackups()
  assert.equal(rows.length, 1, `同一天应该只有 1 份快照，实际 ${rows.length} 份`)
  assert.equal(rows[0].day, dayKeyOf())
})

test('快照最多留 7 份，第 8 天把最旧的挤掉', async () => {
  await db.localBackups.clear()
  const base = Date.now() - 8 * 86400000
  for (let i = 0; i < 7; i++) {
    await db.localBackups.add({
      day: `2026-12-0${i + 1}`,
      createdAt: base + i * 86400000,
      payload: { app: 'novel-forge', version: 1, exportedAt: new Date().toISOString(), data: {} } as never,
      bytes: 10,
    })
  }
  // 今天这一份走真实路径，顺手触发裁剪
  await ensureDailyBackup()
  const rows = await listLocalBackups()
  assert.equal(rows.length, 7, '超过 7 份要裁掉最旧的')
  assert.equal(rows.some((r) => r.day === '2026-12-01'), false, '最旧那份应该被删')
})
