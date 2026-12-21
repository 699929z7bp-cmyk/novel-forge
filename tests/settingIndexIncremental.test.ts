import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db, now, refsDirtyState } from '../src/db/db'
import { ensureSettingRefs, rebuildSettingRefs, refreshChapterRefs, resetRefsInflight } from '../src/lib/settingIndex'
import { makeChapter, makeProject } from './support'

/**
 * U-3：引用索引按章增量。
 *
 * 钉死三件事：
 *   1. 改一章正文，只重算这一章：别的章那几行原样不动（不是整本重建）
 *   2. 改设定（改名/删条目）还是整本重建：标记里没有章 id 就走全量
 *   3. 增量算出来的结果和整本重建一致（不能为了快而算错）
 */

const setup = async (texts: string[]) => {
  resetRefsInflight()
  const pid = (await db.projects.add(makeProject())) as number
  const ids: number[] = []
  for (let i = 0; i < texts.length; i++) {
    ids.push((await db.chapters.add(makeChapter(pid, { index: i + 1, content: texts[i] }))) as number)
  }
  const term = (await db.terms.add({
    projectId: pid, name: '青云宗', aliases: [], kind: '组织', note: '', revealVolume: 1,
    createdAt: now(), updatedAt: now(),
  })) as number
  return { pid, ids, term }
}

const clean = async (pid: number) => {
  await db.settingRefs.where('projectId').equals(pid).delete()
  await db.terms.where('projectId').equals(pid).delete()
  await db.chapters.where('projectId').equals(pid).delete()
  await db.projects.delete(pid)
  resetRefsInflight()
}

test('U-3 增量：改第 1 章只重算第 1 章，第 2 章那几行不动', async () => {
  const { pid, ids } = await setup(['青云宗来了。', '青云宗又来了。'])
  await rebuildSettingRefs(pid)
  const before = await db.settingRefs.where('projectId').equals(pid).toArray()
  const row2 = before.find((r) => r.chapterId === ids[1])
  assert.ok(row2, '前置：第 2 章有命中')
  const stamp2 = row2.updatedAt

  // 改第 1 章：不再提任何设定
  await db.chapters.update(ids[0], { content: '只是走路。' })
  const state = refsDirtyState(pid)
  assert.deepEqual(state?.ids, [ids[0]], '钩子记下了「只脏了这一章」')

  await ensureSettingRefs(pid)

  const after = await db.settingRefs.where('projectId').equals(pid).toArray()
  assert.equal(after.filter((r) => r.chapterId === ids[0]).length, 0, '第 1 章的行被清掉')
  const row2b = after.find((r) => r.chapterId === ids[1])
  assert.equal(row2b?.updatedAt, stamp2, '第 2 章的行是原来那一行（没有整本重建）')
  assert.equal(refsDirtyState(pid), null, '算完就清标记')
  await clean(pid)
})

test('U-3 增量：算出来的结果和整本重建一致', async () => {
  const { pid, ids } = await setup(['青云宗来了，青云宗说不。', '别的事。'])
  await rebuildSettingRefs(pid)
  await db.chapters.update(ids[1], { content: '青云宗在这里出现两次：青云宗。' })
  await ensureSettingRefs(pid)

  const inc = await db.settingRefs.where('projectId').equals(pid).toArray()
  const incShape = inc
    .map((r) => `${r.chapterId}:${r.sourceId}:${r.count}`)
    .sort()
  await rebuildSettingRefs(pid)
  const full = await db.settingRefs.where('projectId').equals(pid).toArray()
  const fullShape = full
    .map((r) => `${r.chapterId}:${r.sourceId}:${r.count}`)
    .sort()
  assert.deepEqual(incShape, fullShape)
  await clean(pid)
})

test('U-3 增量：改设定没有章 id，走整本重建（别人的行也刷新）', async () => {
  const { pid, ids, term } = await setup(['青云宗来了。', '别的事。'])
  await rebuildSettingRefs(pid)
  const before = await db.settingRefs.where('projectId').equals(pid).toArray()
  const stamp = before[0]?.updatedAt

  // 设定改名：影响全书，标记里不该有章 id
  await db.terms.update(term, { name: '青云剑宗' })
  const state = refsDirtyState(pid)
  assert.equal(state?.ids, null, '设定改动 = 不知道哪几章，只能全量')

  await ensureSettingRefs(pid)
  const after = await db.settingRefs.where('projectId').equals(pid).toArray()
  assert.equal(after.length, 0, '改名后旧名不再命中（第 1 章里写的是旧名）')
  assert.ok(stamp != null)
  await db.chapters.update(ids[0], { content: '青云剑宗来了。' })
  await ensureSettingRefs(pid)
  const hit = await db.settingRefs.where('projectId').equals(pid).toArray()
  assert.equal(hit[0]?.sourceName, '青云剑宗')
  await clean(pid)
})

test('U-3 单章重算：删掉旧行、写入新行，不重复累加', async () => {
  const { pid, ids } = await setup(['青云宗来了。'])
  await rebuildSettingRefs(pid)
  assert.equal((await db.settingRefs.where('projectId').equals(pid).count()), 1)
  await db.chapters.update(ids[0], { content: '青云宗来了，青云宗又来了。' })
  await refreshChapterRefs(pid, [ids[0]])
  await refreshChapterRefs(pid, [ids[0]])
  const rows = await db.settingRefs.where('projectId').equals(pid).toArray()
  assert.equal(rows.length, 1, '重算多少遍都只有一行')
  assert.equal(rows[0].count, 2)
  await clean(pid)
})
