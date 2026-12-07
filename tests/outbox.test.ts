import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db } from '../src/db/db'
import { ackOutbox, flushOutbox, installOutboxHooks, noteChange, pauseOutbox, pendingCount } from '../src/lib/outbox'
import { makeChapter, makeProject } from './support'

installOutboxHooks()

test('新建一行 → 缓冲里立刻有一笔，落盘后进 outbox', async () => {
  const projectId = (await db.projects.add(makeProject())) as number
  const id = (await db.chapters.add(makeChapter(projectId, { index: 1 }))) as number
  assert.ok(pendingCount() >= 1, '缓冲区应该记下这笔')
  await flushOutbox()
  const rows = await db.outbox.toArray()
  const row = rows.find((r) => r.tbl === 'chapters')
  assert.ok(row, '章节的改动必须进队列')
  assert.equal(row!.op, 'upsert')
  assert.equal(row!.projectId, projectId)
  const ch = await db.chapters.get(id)
  assert.equal(row!.gid, ch!.gid, '队列里的 gid 必须和行上的一致')
})

test('同一行改两次 → 队列里只留一条，时间取最后一次', async () => {
  const projectId = (await db.projects.toCollection().first())!.id!
  const ch = (await db.chapters.toCollection().first())!
  const before = (await db.outbox.where('[tbl+gid]').equals(['chapters', ch.gid!]).count()) as number
  assert.equal(before, 1)

  await db.chapters.update(ch.id!, { title: '改一次', updatedAt: 111 })
  await db.chapters.update(ch.id!, { title: '改两次', updatedAt: 222 })
  await flushOutbox()

  const rows = (await db.outbox.where('[tbl+gid]').equals(['chapters', ch.gid!]).toArray()) as Array<{ at: number; op: string }>
  assert.equal(rows.length, 1, '同一行不许堆成两条')
  assert.equal(rows[0].at, 222, '时间要取最后一次')
  assert.equal(rows[0].op, 'upsert')
  assert.equal((await db.chapters.get(ch.id!))!.title, '改两次')
  assert.equal(projectId, (await db.chapters.get(ch.id!))!.projectId)
})

test('删除 → op 变 delete，推成功后 ack 清掉', async () => {
  const ch = (await db.chapters.toCollection().first())!
  await db.chapters.delete(ch.id!)
  await flushOutbox()
  const row = (await db.outbox.where('[tbl+gid]').equals(['chapters', ch.gid!]).first()) as { op: string } | undefined
  assert.ok(row, '删除也要入队')
  assert.equal(row!.op, 'delete')

  const n = await ackOutbox([{ tbl: 'chapters', gid: ch.gid! }])
  assert.equal(n, 1)
  assert.equal(await db.outbox.where('[tbl+gid]').equals(['chapters', ch.gid!]).count(), 0)
})

test('pauseOutbox 期间不记账（整库导入时用）', async () => {
  const projectId = (await db.projects.toCollection().first())!.id!
  const resume = pauseOutbox()
  await db.chapters.add(makeChapter(projectId, { index: 7 }))
  resume()
  await flushOutbox()
  const n = await db.outbox.where('tbl').equals('chapters').count()
  assert.equal(n, 0, '暂停期间新增的行不该入队')
})

test('noteChange 忽略空 gid，不产生垃圾队列', async () => {
  noteChange('chapters', 1, '', 'upsert', 1)
  assert.equal(pendingCount(), 0)
  assert.equal(await flushOutbox(), 0)
})
