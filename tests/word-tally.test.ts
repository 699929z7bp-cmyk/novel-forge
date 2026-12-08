import './support' // 必须最先：先把 fake-indexeddb 挂上，再让 src/db/db.ts 求值
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { db } from '../src/db/db'
import { countWords } from '../src/lib/rules'
import { readWordTally, resetWordTally, seedWordTally } from '../src/lib/wordTally'
import { makeChapter, makeProject } from './support'

test('字数账本：首次整本扫一遍，之后增/改/删都按增量走', async () => {
  resetWordTally()
  await db.chapters.clear()
  await db.projects.clear()

  const pid = await db.projects.add(makeProject() as never)
  const a = '一二三四五' // 5
  const b = '六七八九十勾' // 6
  await db.chapters.bulkAdd([makeChapter(pid, { index: 1, content: a }), makeChapter(pid, { index: 2, content: b })] as never)

  await seedWordTally(pid)
  assert.equal(readWordTally(pid), countWords(a) + countWords(b), '整本扫一遍应等于逐章字数之和')

  // 改一章：+3 字
  const row = await db.chapters.where('projectId').equals(pid).and((c) => c.index === 2).first()
  await db.chapters.update(row!.id!, { content: b + '甲乙丙' })
  assert.equal(readWordTally(pid), countWords(a) + countWords(b + '甲乙丙'), '改稿应只加增量，不重扫')

  // 新写一章
  await db.chapters.add(makeChapter(pid, { index: 3, content: '丁戊己庚辛壬' }) as never)
  assert.equal(readWordTally(pid), countWords(a) + countWords(b + '甲乙丙') + countWords('丁戊己庚辛壬'), '新增章节要记上')

  // 删一章
  const third = await db.chapters.where('projectId').equals(pid).and((c) => c.index === 3).first()
  await db.chapters.delete(third!.id!)
  assert.equal(readWordTally(pid), countWords(a) + countWords(b + '甲乙丙'), '删章要扣掉')

  // 整库重置后不再沿用旧数
  resetWordTally()
  assert.equal(readWordTally(pid), 0, '重置后账本清零')
})

test('字数账本：另一个窗口写字，这边也要跟着变', async () => {
  resetWordTally()
  await db.chapters.clear()
  await db.projects.clear()

  const pid = await db.projects.add(makeProject() as never)
  await db.chapters.add(makeChapter(pid, { index: 1, content: '一二三' }) as never)
  await seedWordTally(pid)
  assert.equal(readWordTally(pid), 3)

  // sibling 冒充「另一个窗口」：本进程发一条增量，账本要照收
  const other = new BroadcastChannel('nf:word-tally')
  const waited = new Promise<void>((res) => setTimeout(res, 60))
  other.postMessage({ pid, delta: 4 })
  await waited
  assert.equal(readWordTally(pid), 7, '另一个窗口的增量要加上')

  // 另一个窗口整库导入：这边应清账，等下条 seed 重新算
  other.postMessage({ pid: null, reset: true })
  await new Promise<void>((res) => setTimeout(res, 60))
  assert.equal(readWordTally(pid), 0, '另一个窗口整库替换后要清账')
  other.close()
})
