import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db, now } from '../src/db/db'
import { chapterSettingBrief } from '../src/lib/chapterSettingBrief'
import { resetRefsInflight } from '../src/lib/settingIndex'
import { makeChapter, makeProject } from './support'

/**
 * U-2：细纲页的「本章设定清单」。
 *
 * 钉死四件事：
 *   1. 只报这一章真的提到了的（别的章提到了不算）
 *   2. 索引没建时不能装作「什么都没提」（先重建再看）
 *   3. 金手指首次使用章标在本章、正文没提 → 点出来
 *   4. 本卷解锁的等级、正文没提 → 点出来
 */

const setup = async (content: string) => {
  resetRefsInflight()
  const pid = (await db.projects.add(makeProject())) as number
  const ch = (await db.chapters.add(makeChapter(pid, { index: 1, content }))) as number
  const other = (await db.chapters.add(makeChapter(pid, { index: 2, content: '第 2 章写的是别的事。' }))) as number
  const term = (await db.terms.add({
    projectId: pid, name: '青云宗', aliases: [], kind: '组织', note: '', revealVolume: 1,
    createdAt: now(), updatedAt: now(),
  })) as number
  const gf = (await db.goldenFingers.add({
    projectId: pid, name: '破钟', ability: '', boundary: '', cost: '', growthPath: '',
    failCondition: '', counter: '', revealVolume: 1, awakeningChapter: 1,
    createdAt: now(), updatedAt: now(),
  })) as number
  await db.powerSystems.add({
    projectId: pid,
    tiers: [{ uid: 't1', name: '筑基', mark: '', condition: '', revealVolume: 1 }],
    relations: '',
    updatedAt: now(),
  } as never)
  await db.volumes.add({ projectId: pid, index: 1, title: '第一卷', fromChapter: 1, toChapter: 10, order: 1, note: '', createdAt: now(), updatedAt: now() } as never)
  return { pid, ch, other, term, gf }
}

const clean = async (pid: number) => {
  await db.settingRefs.where('projectId').equals(pid).delete()
  await db.terms.where('projectId').equals(pid).delete()
  await db.goldenFingers.where('projectId').equals(pid).delete()
  await db.powerSystems.where('projectId').equals(pid).delete()
  await db.volumes.where('projectId').equals(pid).delete()
  await db.chapters.where('projectId').equals(pid).delete()
  await db.projects.delete(pid)
}

test('U-2 清单：只算这一章提到的那几条，带次数', async () => {
  const { pid, ch, term } = await setup('青云宗的人来了，青云宗说不行。破钟响了。')
  const brief = await chapterSettingBrief(pid, { id: ch, index: 1 }, [])
  assert.equal(brief.hasText, true)
  assert.equal(brief.built, true)

  const t = brief.hits.find((h) => h.table === 'terms')
  assert.equal(t?.id, term)
  assert.equal(t?.name, '青云宗')
  assert.equal(t?.count, 2, '同一章出现两次就是两次')
  assert.equal(brief.total, brief.hits.reduce((n, h) => n + h.count, 0))
  await clean(pid)
})

test('U-2 清单：索引是空的也会先建，不会报假空态', async () => {
  const { pid, ch } = await setup('破钟响了一下。')
  assert.equal(await db.settingRefs.where('projectId').equals(pid).count(), 0, '前置：索引确实是空的')
  const brief = await chapterSettingBrief(pid, { id: ch, index: 1 }, [])
  assert.ok(brief.hits.length > 0, '按需建索引后应该有命中')
  await clean(pid)
})

test('U-2 缺口：金手指标了本章第一次用、正文没提，要点出来', async () => {
  const { pid, ch } = await setup('这一章只写了走路。')
  const brief = await chapterSettingBrief(pid, { id: ch, index: 1 }, [])
  assert.ok(brief.gaps.some((g) => /破钟/.test(g) && /第一次用/.test(g)), brief.gaps.join(' / '))

  // 提了就不再报
  await db.chapters.update(ch, { content: '破钟响了。' })
  await db.settingRefs.clear()
  const again = await chapterSettingBrief(pid, { id: ch, index: 1 }, [])
  assert.ok(!again.gaps.some((g) => /破钟/.test(g)))
  await clean(pid)
})

test('U-2 缺口：本卷解锁的等级、正文没提，要点出来', async () => {
  const { pid, ch } = await setup('这一章只写了走路。')
  const volumes = (await db.volumes.where('projectId').equals(pid).toArray()) as never
  const brief = await chapterSettingBrief(pid, { id: ch, index: 1 }, volumes)
  assert.ok(brief.gaps.some((g) => /筑基/.test(g)), brief.gaps.join(' / '))
  await clean(pid)
})

test('U-2 清单：本章没正文时只说「还没有正文」，不催也不猜', async () => {
  const { pid } = await setup('')
  const ch2 = (await db.chapters.add(makeChapter(pid, { index: 3, content: '' }))) as number
  const brief = await chapterSettingBrief(pid, { id: ch2, index: 3 }, [])
  assert.equal(brief.hasText, false)
  assert.deepEqual(brief.gaps, [], '没正文就别谈「该提到却没提」')
  await clean(pid)
})
