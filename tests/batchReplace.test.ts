import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db } from '../src/db/db'
import { applyReplace, revertReplace, scanReplace } from '../src/lib/batchReplace'

const P = 9101 // 专用 projectId，避免和别的用例互相看见

const addChapter = (index: number, content: string, extra: Record<string, unknown> = {}) =>
  db.chapters.add({
    projectId: P, index, title: `第${index}章`, goal: '', conflict: '', hookType: '', pleasureType: '',
    characterIds: [], wordTarget: 2500, content, status: 'draft',
    createdAt: 1_700_000_000_000, updatedAt: 1_700_000_000_000, writtenAt: 1_600_000_000_000,
    ...extra,
  } as never)

test('批量替换：扫一遍只数命中，一个字都不改', async () => {
  const a = await addChapter(1, '林轩走进院子，看见林轩。')
  const b = await addChapter(2, '他没回头，只把伞往林轩那边偏了偏。')
  const c = await addChapter(3, '这一章没有那个名字。')
  const r = await scanReplace([a as number, b as number, c as number], '林轩')
  assert.equal(r.hits, 3)
  assert.equal(r.chapters, 2)
  assert.equal((await db.chapters.get(a as number))?.content, '林轩走进院子，看见林轩。')
  await db.chapters.bulkDelete([a as number, b as number, c as number])
})

test('批量替换：真写之后每章都留了「批量替换前」，status / writtenAt 不动', async () => {
  const a = await addChapter(1, '林轩走进院子。')
  const r = await applyReplace([a as number], '林轩', '林霄')
  assert.equal(r.hits, 1)
  assert.equal(r.chapters, 1)
  assert.equal(r.failed, 0)
  assert.equal(r.taken.length, 1)
  const row = await db.chapters.get(a as number)
  assert.equal(row?.content, '林霄走进院子。')
  // 批量替换不是「今天写了 1500 章」：写作时间和状态都不该被刷
  assert.equal(row?.status, 'draft')
  assert.equal(row?.writtenAt, 1_600_000_000_000)
  const reasons = (await db.snapshots.where('chapterId').equals(a as number).toArray()).map((s) => s.reason)
  assert.deepEqual(reasons, ['批量替换前'])
  await db.snapshots.where('chapterId').equals(a as number).delete()
  await db.chapters.delete(a as number)
})

test('批量替换：整批撤销回到替换前，且撤销前给现在这版留了底', async () => {
  const a = await addChapter(1, '林轩走进院子，看见林轩。')
  const b = await addChapter(2, '伞往林轩那边偏了偏。')
  const r = await applyReplace([a as number, b as number], '林轩', '林霄')
  assert.equal(r.hits, 3)
  const back = await revertReplace(r.taken)
  assert.equal(back.restored, 2)
  assert.equal(back.failed, 0)
  assert.equal((await db.chapters.get(a as number))?.content, '林轩走进院子，看见林轩。')
  assert.equal((await db.chapters.get(b as number))?.content, '伞往林轩那边偏了偏。')
  const reasons = (await db.snapshots.where('chapterId').equals(a as number).toArray()).map((s) => s.reason)
  assert.deepEqual(reasons.sort(), ['恢复前', '批量替换前'].sort())
  await db.snapshots.where('chapterId').anyOf([a as number, b as number]).delete()
  await db.chapters.bulkDelete([a as number, b as number])
})

test('批量替换：取消立刻生效，一处都不写', async () => {
  const a = await addChapter(1, '林轩走进院子。')
  const r = await applyReplace([a as number], '林轩', '林霄', { shouldCancel: () => true })
  assert.equal(r.canceled, true)
  assert.equal((await db.chapters.get(a as number))?.content, '林轩走进院子。')
  assert.equal((await db.snapshots.where('chapterId').equals(a as number).count()), 0)
  await db.chapters.delete(a as number)
})

test('批量替换：空词不扫不写（不能把每个字之间都当命中）', async () => {
  const a = await addChapter(1, '正文')
  const s = await scanReplace([a as number], '')
  const r = await applyReplace([a as number], '', 'x')
  assert.deepEqual(s, { hits: 0, chapters: 0, canceled: false })
  assert.equal(r.hits, 0)
  assert.equal((await db.chapters.get(a as number))?.content, '正文')
  await db.chapters.delete(a as number)
})

test('批量替换：不存在的章 id 直接跳过，不炸', async () => {
  const r = await applyReplace([999999], '林', 'x')
  assert.equal(r.hits, 0)
  assert.equal(r.failed, 0)
})
