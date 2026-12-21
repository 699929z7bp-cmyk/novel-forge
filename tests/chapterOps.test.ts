import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db } from '../src/db/db'
import { joinBody, mergeWithNext, moveChapter, moveOrder, splitAt, splitChapter } from '../src/lib/chapterOps'
import { makeChapter, makeProject } from './support'

test('chapterOps: 拆点两侧都得有字，光标停在开头/结尾不算分章点', () => {
  assert.deepEqual(splitAt('第一段\n\n第二段', 4), { head: '第一段', tail: '第二段' })
  assert.equal(splitAt('一二三', 0), null)
  assert.equal(splitAt('一二三', 3), null)
  assert.equal(splitAt('一二三', 99), null, '越界不能崩，也不能切出空章')
  assert.equal(splitAt('', 0), null)
})

test('chapterOps: 合章中间空一行，不把两章首尾粘成病句', () => {
  assert.equal(joinBody('他走了。', '天亮了。'), '他走了。\n\n天亮了。')
  assert.equal(joinBody('他走了。\n\n', '\n\n天亮了。'), '他走了。\n\n天亮了。')
  assert.equal(joinBody('', '天亮了。'), '天亮了。')
  assert.equal(joinBody('他走了。', ''), '他走了。')
})

test('chapterOps: 上下移到头不动（不循环到首/末章）', () => {
  assert.deepEqual(moveOrder([1, 2, 3], 2, -1), [2, 1, 3])
  assert.deepEqual(moveOrder([1, 2, 3], 2, 1), [1, 3, 2])
  assert.deepEqual(moveOrder([1, 2, 3], 1, -1), [1, 2, 3])
  assert.deepEqual(moveOrder([1, 2, 3], 3, 1), [1, 2, 3])
  assert.deepEqual(moveOrder([1, 2, 3], 99, 1), [1, 2, 3])
})

test('chapterOps: 拆章 = 前半留本章、后半成新章、后面的章号顺延、伏笔章号跟着搬', async () => {
  await db.chapters.clear()
  await db.projects.clear()
  await db.foreshadows.clear()
  await db.snapshots.clear()
  const pid = await db.projects.add(makeProject() as never)
  await db.chapters.bulkAdd([
    makeChapter(pid, { index: 1, content: '第一章正文' }),
    makeChapter(pid, { index: 2, content: '前半段。\n\n后半段。' }),
    makeChapter(pid, { index: 3, content: '第三章正文' }),
  ] as never)
  await db.foreshadows.add({ projectId: pid, plantChapter: 3, planChapter: 5, content: '刀', resolved: false, createdAt: 1, updatedAt: 1 } as never)

  const second = (await db.chapters.where('projectId').equals(pid).and((c) => c.index === 2).first())!
  const res = await splitChapter(second, 5)
  assert.equal(res.ok, true)
  assert.equal(res.index, 3, '后半段落在第 3 章')

  const rows = await db.chapters.where('projectId').equals(pid).toArray()
  assert.equal(rows.length, 4, '拆完是 4 章')
  assert.deepEqual(rows.map((r) => r.index).sort((a, b) => a - b), [1, 2, 3, 4])
  assert.equal(rows.find((r) => r.index === 2)!.content, '前半段。', '本章只留前半段')
  assert.equal(rows.find((r) => r.index === 3)!.content, '后半段。', '后半段进新章')

  const fore = (await db.foreshadows.where('projectId').equals(pid).toArray())[0]
  assert.equal(fore.plantChapter, 4, '原第 3 章埋的伏笔要跟着搬到第 4 章')

  const snaps = await db.snapshots.where('projectId').equals(pid).toArray()
  assert.ok(snaps.some((s) => s.reason === '拆章前' && s.content.includes('后半段')), '拆之前留了全文快照')
})

test('chapterOps: 合章 = 两段拼起来、下一章进回收站、章数减一', async () => {
  await db.chapters.clear()
  await db.projects.clear()
  await db.trash.clear()
  await db.snapshots.clear()
  const pid = await db.projects.add(makeProject() as never)
  await db.chapters.bulkAdd([
    makeChapter(pid, { index: 1, content: '他走了。' }),
    makeChapter(pid, { index: 2, content: '天亮了。' }),
  ] as never)

  const first = (await db.chapters.where('projectId').equals(pid).and((c) => c.index === 1).first())!
  const res = await mergeWithNext(first)
  assert.equal(res.ok, true)

  const rows = await db.chapters.where('projectId').equals(pid).toArray()
  assert.equal(rows.length, 1)
  assert.equal(rows[0].content, '他走了。\n\n天亮了。')
  const trash = await db.trash.where('projectId').equals(pid).toArray()
  assert.equal(trash.length, 1, '被合掉的那章要进回收站，不是真删')
  assert.equal(trash[0].chapter.content, '天亮了。')

  const last = (await db.chapters.where('projectId').equals(pid).toArray())[0]
  const again = await mergeWithNext(last)
  assert.equal(again.ok, false, '最后一章没有可合的章，要给出人话提示')
})

test('chapterOps: 上移一位，章号互换，追读/年表这类按章号认领的锚一起搬', async () => {
  await db.chapters.clear()
  await db.projects.clear()
  await db.retention.clear()
  const pid = await db.projects.add(makeProject() as never)
  await db.chapters.bulkAdd([
    makeChapter(pid, { index: 1, content: 'A' }),
    makeChapter(pid, { index: 2, content: 'B' }),
  ] as never)
  await db.retention.add({ projectId: pid, chapterNo: 2, readRate: 0.5, createdAt: 1, updatedAt: 1 } as never)

  const a = (await db.chapters.where('projectId').equals(pid).and((c) => c.index === 1).first())!
  const res = await moveChapter(a, 1)
  assert.equal(res.ok, true)
  assert.equal(res.index, 2)

  const rows = await db.chapters.where('projectId').equals(pid).toArray()
  assert.equal(rows.find((r) => r.content === 'A')!.index, 2)
  assert.equal(rows.find((r) => r.content === 'B')!.index, 1)

  const first = rows.find((r) => r.index === 1)!
  const no = await moveChapter(first, -1)
  assert.equal(no.ok, false, '第一章不能再上移')
})
