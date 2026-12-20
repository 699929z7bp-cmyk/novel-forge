import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db, chapterMetaDirtyToken } from '../src/db/db'
import { chapterMetaOf, rebuildChapterMeta } from '../src/db/queries'
import { getDirectionStatus } from '../src/lib/direction'
import { makeChapter, makeProject } from './support'
import type { ChapterMeta, DirectionProfile } from '../src/db/types'

test('章节元数据只取 index / 爽点 / 钩子 + 取样数，不带正文', async () => {
  const p1 = (await db.projects.add(makeProject({ title: '大书' }))) as number
  const p2 = (await db.projects.add(makeProject({ title: '另一本' }))) as number
  const big = '正'.repeat(3000)
  await db.chapters.bulkAdd([
    makeChapter(p1, { index: 2, pleasureType: '解谜', hookType: '危机悬置', content: big }),
    makeChapter(p1, { index: 1, pleasureType: '升级', hookType: '信息缺口', content: big }),
    makeChapter(p2, { index: 1, pleasureType: '情感', hookType: '关系变化', content: big }),
  ])

  const meta = await chapterMetaOf(p1)
  assert.equal(meta.length, 2)
  assert.deepEqual(
    Object.keys(meta[0]).sort(),
    ['chapterId', 'hookType', 'index', 'pleasureType', 'signals', 'status', 'title', 'updatedAt', 'wordCount', 'wordTarget', 'writtenAt'],
    '投影只带目录要的轻字段（标题/状态/字数），content / goal / characterIds 一律不进来',
  )
  assert.equal(meta[0].wordCount, 3000, '字数在落投影时算好，正文页不再全书 countWords')
  assert.equal(meta[0].signals?.words, 3000)
  assert.equal(meta[0].signals?.dePer100, 0)
  assert.equal(meta[0].index, 1, '按 index 排好序')
  assert.equal(meta[1].index, 2)
  assert.equal(meta[0].pleasureType, '升级')
  assert.equal(meta[1].hookType, '危机悬置')
})

test('方向规则只吃元数据也能算出同一组结论', async () => {
  const project = makeProject({ title: '元数据验收' })
  const projectId = (await db.projects.add(project)) as number
  const dir: DirectionProfile = {
    projectId,
    pov: '第三人称限知',
    structure: '单线推进',
    tone: '悬疑压迫',
    style: '白描快节奏',
    mainPleasure: '解谜',
    mainHook: '危机悬置',
    likeWhat: '像《规则怪谈》',
    different: '主角是物业',
    oneLine: '一个物业经理，用业主手册在怪谈小区里活到天亮',
    discipline: ['不写长说明段', '主角每章至少主动一次', '反派不降智'],
    note: '',
    updatedAt: Date.now(),
  }
  const meta: ChapterMeta[] = [
    { index: 1, pleasureType: '解谜', hookType: '危机悬置' },
    { index: 2, pleasureType: '', hookType: '' },
  ]
  const status = getDirectionStatus(dir, project, meta, [])
  // 只有 2 章，样本不足：不给漂移结论，只给 info
  assert.equal(status.completion.total, 10)
  assert.equal(status.completion.done, 10)
  assert.equal(status.info.some((i) => i.key === 'pleasure-sample'), true)
})

test('投影表：章正文改了，下一次查询按脏标记重建', async () => {
  const projectId = (await db.projects.add(makeProject({ title: '投影重建' }))) as number
  const chapterId = (await db.chapters.add(makeChapter(projectId, { index: 1, content: '他走。' }))) as number

  const first = await rebuildChapterMeta(projectId)
  assert.equal(first[0].signals?.words, 2)
  assert.equal(chapterMetaDirtyToken(projectId), null, '重建后应清掉脏标记')
  assert.equal(await db.chapterMeta.where('projectId').equals(projectId).count(), 1)

  await db.chapters.update(chapterId, { content: '他走。他停。他回头看。' })
  assert.ok(chapterMetaDirtyToken(projectId), '改章必须重新标脏')

  const second = await chapterMetaOf(projectId)
  assert.equal(second[0].signals?.words, 8, '第二次查询要拿到新正文的取样')
  await rebuildChapterMeta(projectId)
  assert.equal(chapterMetaDirtyToken(projectId), null)
  assert.equal(await db.chapterMeta.where('projectId').equals(projectId).count(), 1, '同一章只留一行投影')
})

test('投影表：改 1 章只重算这 1 章，不动其它章', async () => {
  const projectId = (await db.projects.add(makeProject({ title: '增量投影' }))) as number
  const a = (await db.chapters.add(makeChapter(projectId, { index: 1, content: '甲'.repeat(10) }))) as number
  const b = (await db.chapters.add(makeChapter(projectId, { index: 2, content: '乙'.repeat(20) }))) as number
  await rebuildChapterMeta(projectId)

  const calls: number[][] = []
  const orig = db.chapters.bulkGet.bind(db.chapters)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ;(db.chapters as any).bulkGet = async (ids: number[]) => {
    calls.push([...ids])
    return orig(ids)
  }
  try {
    await db.chapters.update(a, { content: '甲'.repeat(99) })
    const list = await chapterMetaOf(projectId)
    assert.equal(list.find((c) => c.chapterId === a)?.wordCount, 99, '改过的那章要拿到新字数')
    assert.equal(list.find((c) => c.chapterId === b)?.wordCount, 20, '没改的章照旧')
    assert.deepEqual(calls.at(-1), [a], '只按 id 取改过的那一章，不读全书正文')
  } finally {
    ;(db.chapters as any).bulkGet = orig
  }
})
