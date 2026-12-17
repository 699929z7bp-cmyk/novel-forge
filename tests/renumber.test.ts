import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db } from '../src/db/db'
import { reorderChapters } from '../src/lib/renumber'
import { makeChapter, makeProject, makeVolume } from './support'

/**
 * 一张「已经写了一部分」的书：3 章、1 条伏笔（第 2 章埋 / 第 3 章收）、
 * 1 条追读（第 2 章）、1 个卷区间（第 1-2 章）、人物与名词首章、年表节点、1 个快照。
 * 然后把第 3 章拖到最前面，检查这些按「章号」引用的东西有没有跟着搬。
 */
async function seed() {
  const projectId = (await db.projects.add(makeProject())) as number
  const c1 = (await db.chapters.add(makeChapter(projectId, { index: 1, title: '第一章', content: '开头' }))) as number
  const c2 = (await db.chapters.add(makeChapter(projectId, { index: 2, title: '第二章', content: '中段' }))) as number
  const c3 = (await db.chapters.add(makeChapter(projectId, { index: 3, title: '第三章', content: '末段' }))) as number

  const foreshadowId = (await db.foreshadows.add({
    projectId,
    plantChapter: 2,
    planChapter: 3,
    content: '破钟第一次响',
    resolved: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  })) as number

  // 认不出的章号（第 99 章，早就删了）不该被重排抹成空
  const danglingId = (await db.foreshadows.add({
    projectId,
    plantChapter: 1,
    planChapter: 99,
    content: '一个悬空的回收计划',
    resolved: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  })) as number

  await db.retention.add({
    projectId,
    chapterNo: 2,
    reads: 1200,
    note: '',
    createdAt: Date.now(),
    updatedAt: Date.now(),
  })
  await db.volumes.add(makeVolume(projectId, { index: 1, title: '上卷', fromChapter: 1, toChapter: 2 }))
  await db.characters.add({
    projectId,
    name: '林尘',
    aliases: [],
    role: '主角',
    want: '翻身',
    obstacle: '天赋废',
    relationCurve: '先抑后扬',
    firstChapter: 2,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  })
  await db.terms.add({
    projectId,
    name: '灵脉',
    type: '设定',
    definition: '天地灵气走向',
    revealVolume: 1,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  })
  await db.timeline.add({
    projectId,
    order: 1,
    name: '灵气断流',
    when: '二十年前',
    detail: '',
    effect: '',
    chapter: 2,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  })
  await db.snapshots.add({
    projectId,
    chapterId: c2,
    index: 2,
    words: 2,
    content: '中段（旧）',
    at: Date.now(),
    reason: '手动保存前',
  })

  return { projectId, c1, c2, c3, foreshadowId, danglingId }
}

test('拖动第 3 章到最前：所有以章号为锚的引用一起搬', async () => {
  const { projectId, c1, c2, c3, foreshadowId, danglingId } = await seed()

  const res = await reorderChapters(projectId, [c3, c1, c2])
  assert.equal(res.moved, 3, '三章的章号都变了')

  const chapters = await db.chapters.where('projectId').equals(projectId).toArray()
  const indexOf = (id: number) => chapters.find((c) => c.id === id)!.index
  assert.equal(indexOf(c3), 1)
  assert.equal(indexOf(c1), 2)
  assert.equal(indexOf(c2), 3)

  const f = (await db.foreshadows.get(foreshadowId))!
  assert.equal(f.plantChapter, 3, '第 2 章埋 → 现在在第 3 章')
  assert.equal(f.planChapter, 1, '第 3 章收 → 现在在第 1 章')

  const dangling = (await db.foreshadows.get(danglingId))!
  assert.equal(dangling.plantChapter, 2, '第 1 章埋 → 现在在第 2 章')
  assert.equal(dangling.planChapter, 99, '认不出的章号原样留着')

  const retention = await db.retention.where('projectId').equals(projectId).first()
  assert.equal(retention!.chapterNo, 3, '追读从第 2 章跟到第 3 章')

  const character = await db.characters.where('projectId').equals(projectId).first()
  assert.equal(character!.firstChapter, 3)

  // 名词的「首现章」v21 起由正文索引算，不再有存储字段要跟着章号搬
  const term = await db.terms.where('projectId').equals(projectId).first()
  assert.equal(term!.revealVolume, 1, '名词的释放卷次不受章号重排影响')

  const node = await db.timeline.where('projectId').equals(projectId).first()
  assert.equal(node!.chapter, 3)

  const snap = await db.snapshots.where('projectId').equals(projectId).first()
  assert.equal(snap!.index, 3, '快照上展示用的章号也跟着走')

  const volume = await db.volumes.where('projectId').equals(projectId).first()
  assert.deepEqual([volume!.fromChapter, volume!.toChapter], [2, 3], '上卷原本认领第 1-2 章，现在落在第 2-3 章')
  assert.equal(res.warnings.length, 0, '整块挪动不会把卷打散，不该有提示')
})

test('整卷对调：区间跟着章走，不产生重叠提示', async () => {
  const projectId = (await db.projects.add(makeProject({ title: '四章书' }))) as number
  const ids: number[] = []
  for (let i = 1; i <= 4; i++) {
    ids.push((await db.chapters.add(makeChapter(projectId, { index: i, content: `第${i}章正文` }))) as number)
  }
  await db.volumes.add(makeVolume(projectId, { index: 1, fromChapter: 1, toChapter: 2 }))
  await db.volumes.add(makeVolume(projectId, { index: 2, fromChapter: 3, toChapter: 4 }))

  // 下卷整块挪到前面
  const res = await reorderChapters(projectId, [ids[2], ids[3], ids[0], ids[1]])

  const volumes = await db.volumes.where('projectId').equals(projectId).toArray()
  const v1 = volumes.find((v) => v.index === 1)!
  const v2 = volumes.find((v) => v.index === 2)!
  assert.deepEqual([v1.fromChapter, v1.toChapter], [3, 4])
  assert.deepEqual([v2.fromChapter, v2.toChapter], [1, 2])
  assert.equal(res.warnings.length, 0)
})

test('章被打散：区间被迫扩张到盖住别人的章，给出重叠提示', async () => {
  const projectId = (await db.projects.add(makeProject({ title: '打散书' }))) as number
  const ids: number[] = []
  for (let i = 1; i <= 4; i++) {
    ids.push((await db.chapters.add(makeChapter(projectId, { index: i, content: `第${i}章正文` }))) as number)
  }
  await db.volumes.add(makeVolume(projectId, { index: 1, title: '上卷', fromChapter: 1, toChapter: 2 }))
  await db.volumes.add(makeVolume(projectId, { index: 2, title: '下卷', fromChapter: 3, toChapter: 4 }))

  // 1 3 2 4：两卷的章交替，区间必然互相盖住
  const res = await reorderChapters(projectId, [ids[0], ids[2], ids[1], ids[3]])

  const volumes = await db.volumes.where('projectId').equals(projectId).toArray()
  const v1 = volumes.find((v) => v.index === 1)!
  const v2 = volumes.find((v) => v.index === 2)!
  assert.deepEqual([v1.fromChapter, v1.toChapter], [1, 3])
  assert.deepEqual([v2.fromChapter, v2.toChapter], [2, 4])
  assert.equal(res.warnings.length, 1)
  assert.match(res.warnings[0], /重叠/)
})

test('顺序没动就什么都不写', async () => {
  const { projectId, c1, c2, c3 } = await seed()
  const before = await db.chapters.where('projectId').equals(projectId).toArray()
  const res = await reorderChapters(projectId, [c1, c2, c3])
  assert.equal(res.moved, 0)
  const after = await db.chapters.where('projectId').equals(projectId).toArray()
  assert.deepEqual(
    after.map((c) => [c.id, c.index]),
    before.map((c) => [c.id, c.index]),
  )
})