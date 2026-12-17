/**
 * 回收站 7 天承诺（C4）：两个回收站共用一个期限，过期清掉、没到期一条都不许动。
 * 这条承诺写在删除按钮的 title 上（「可在回收站恢复 7 天」），所以它必须有用例守着。
 */
import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db } from '../src/db/db'
import {
  TRASH_DAYS,
  daysLeftAt,
  purgeExpiredSettingTrash,
  purgeExpiredTrash,
  settingTrashCount,
  trashChapter,
  trashSetting,
} from '../src/lib/trash'
import { makeChapter, makeProject } from './support'

const DAY = 86400000

test('回收站：承诺是 7 天，且两个回收站共用同一个数', () => {
  assert.equal(TRASH_DAYS, 7)
})

test('daysLeftAt：当天 7 天、第 3 天剩 4 天、过期不出现负数', () => {
  const now = Date.now()
  assert.equal(daysLeftAt(now), 7)
  assert.equal(daysLeftAt(now - 3 * DAY), 4)
  assert.equal(daysLeftAt(now - 6 * DAY), 1)
  assert.equal(daysLeftAt(now - 7 * DAY), 0)
  assert.equal(daysLeftAt(now - 30 * DAY), 0, '过了一个月还是 0，不是 -23')
})

test('设定回收站：8 天前清掉、6 天前留着、刚好过 7 天也清', async () => {
  const projectId = await db.projects.add(makeProject())
  const now = Date.now()
  const put = (name: string, deletedAt: number) =>
    db.settingTrash.add({
      projectId,
      table: 'terms',
      rowId: 1,
      snapshot: { projectId, name, type: '地名', definition: '', aliases: [] },
      label: `${name} · 地名`,
      deletedAt,
    })

  await put('八天前', now - 8 * DAY)
  await put('六天前', now - 6 * DAY)
  await put('刚好七天', now - 7 * DAY - 2000) // 比截止线早 2 秒
  assert.equal(await settingTrashCount(projectId), 3)

  const removed = await purgeExpiredSettingTrash()
  assert.equal(removed, 2, '只清两条：八天前 + 刚过 7 天那条')

  const left = await db.settingTrash.toArray()
  assert.equal(left.length, 1)
  assert.equal(left[0].label, '六天前 · 地名', '6 天前那条必须还能恢复')
})

test('章节回收站：同一个期限，过期清、未过期留', async () => {
  const projectId = await db.projects.add(makeProject())
  const now = Date.now()
  const ids: number[] = []
  for (const [index, age] of [[1, 8], [2, 6], [3, 2]] as const) {
    const chapterId = (await db.chapters.add(makeChapter(projectId, { index }))) as number
    await trashChapter(chapterId)
    ids.push(index)
    // trash 表的 deletedAt 没建索引（回收站只有几十条，不值得建），按主键改
    const entry = (await db.trash.toArray()).find((r) => r.chapter.index === index)
    assert.ok(entry?.id != null, `第 ${index} 章应该躺在回收站里`)
    await db.trash.update(entry!.id!, { deletedAt: now - age * DAY })
  }
  assert.equal(await db.trash.count(), 3)
  assert.equal(await purgeExpiredTrash(), 1, '只清 8 天前那一章')
  assert.deepEqual(
    (await db.trash.toArray()).map((r) => r.index).sort(),
    [2, 3],
    '第 2、3 章（6 天 / 2 天前删的）还留在回收站',
  )
  assert.equal(await db.chapters.count(), 0, '回收站里的章不在正文表里')
})

test('设定回收站：刚删的一条，清过期时不会被误清', async () => {
  const projectId = await db.projects.add(makeProject())
  const now = Date.now()
  const id = (await db.terms.add({
    projectId,
    name: '刚删的',
    type: '地名',
    definition: '',
    aliases: [],
    note: '',
    createdAt: now,
    updatedAt: now,
  })) as number
  const trashId = await trashSetting('terms', { id, projectId })
  assert.ok(trashId)
  assert.equal(await purgeExpiredSettingTrash(), 0)
  assert.equal(await settingTrashCount(projectId), 1)
})
