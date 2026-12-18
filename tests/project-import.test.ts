import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { parseProjectJson } from '../src/lib/import/projectJson'
import { importProjectData } from '../src/lib/import/projectImport'
import { db } from '../src/db/db'

/** 造一份和 exportProjectJson 同形状的载荷（字段名以 projects.ts / db 表为准）。 */
function projectPayload() {
  return {
    app: 'novel-forge',
    kind: 'project',
    version: 1,
    exportedAt: '2026-12-15T02:00:00.000Z',
    project: {
      id: 7,
      gid: 'aaaaaaaa-1111-4111-8111-111111111111',
      title: '规则怪谈物业',
      genreGroup: '悬疑',
      subGenres: ['规则怪谈'],
      tags: ['物业', '怪谈', '职场'],
      channel: '男频',
      topicLine: '物业经理在规则怪谈小区值班',
      pitch: '谁：物业经理；困境：每晚一条新规则；手段：用业主手册反推；回报：活到天亮',
      pitchChecks: ['a', 'b'],
      targetWords: 1200000,
      chapterWords: 2400,
      dailyWords: 6000,
      verdict: 'keep',
      verdictNote: '规则可复用，能写到 300 章',
      alternatives: ['换成都市异能', '改成短篇合集'],
      createdAt: 1,
      updatedAt: 2,
    },
    data: {
      direction: [
        {
          projectId: 7,
          gid: 'dddddddd-1111-4111-8111-111111111111',
          pov: '第一人称',
          structure: '单线推进',
          tone: '悬疑压迫',
          style: '白描快节奏',
          mainPleasure: '解谜',
          mainHook: '危机悬置',
          likeWhat: '像《规则怪谈》',
          different: '主角是物业而不是住户',
          oneLine: '一个物业经理，用业主手册在怪谈小区里活到天亮',
          discipline: ['不写长说明段', '主角每章至少主动一次', '反派不降智'],
          note: '别写成单元剧',
          updatedAt: 1765764000000,
        },
      ],
      volumes: [{ id: 3, projectId: 7, gid: 'bbbbbbbb-1111-4111-8111-111111111111', title: '第一卷 午夜巡楼', order: 1 }],
      chapters: [
        {
          id: 11,
          projectId: 7,
          gid: 'cccccccc-1111-4111-8111-111111111111',
          index: 1,
          title: '第一条规则',
          goal: '立规则',
          conflict: '电梯里多了一个人',
          hookType: '危机悬置',
          pleasureType: '解谜',
          characterIds: [5],
          wordTarget: 2400,
          storyDay: 7,
          content: '正文一',
          status: 'done',
          writtenAt: 1765700000000,
        },
      ],
      characters: [{ id: 5, projectId: 7, gid: 'eeeeeeee-1111-4111-8111-111111111111', name: '陈默', role: '主角' }],
      worldDims: [{ id: 1, projectId: 7, gid: 'ffffffff-1111-4111-8111-111111111111', name: '规则' }],
    },
  }
}

test('kind:project 回导：方向六维 / 定位 / 纪律 / 备注原样带回', () => {
  const r = parseProjectJson(JSON.stringify(projectPayload()))
  assert.equal(r.ok, true)
  if (!r.ok) return
  const d = r.data
  assert.equal(d.format, 'project')
  assert.deepEqual(d.direction, {
    pov: '第一人称',
    structure: '单线推进',
    tone: '悬疑压迫',
    style: '白描快节奏',
    mainPleasure: '解谜',
    mainHook: '危机悬置',
    likeWhat: '像《规则怪谈》',
    different: '主角是物业而不是住户',
    oneLine: '一个物业经理，用业主手册在怪谈小区里活到天亮',
    discipline: ['不写长说明段', '主角每章至少主动一次', '反派不降智'],
    note: '别写成单元剧',
    updatedAt: 1765764000000,
  })
})

test('kind:project 回导：项目字段与章节业务字段不丢', () => {
  const r = parseProjectJson(JSON.stringify(projectPayload()))
  assert.equal(r.ok, true)
  if (!r.ok) return
  const d = r.data
  assert.deepEqual(d.tags, ['物业', '怪谈', '职场'])
  assert.equal(d.channel, '男频')
  assert.equal(d.verdict, 'keep')
  assert.equal(d.verdictNote, '规则可复用，能写到 300 章')
  assert.deepEqual(d.alternatives, ['换成都市异能', '改成短篇合集'])
  assert.equal(d.targetWords, 1200000)
  assert.equal(d.chapterWords, 2400)
  assert.equal(d.chapters[0].hookType, '危机悬置')
  assert.equal(d.chapters[0].pleasureType, '解谜')
  assert.equal(d.chapters[0].goal, '立规则')
  assert.equal(d.chapters[0].conflict, '电梯里多了一个人')
  assert.equal(d.chapters[0].wordTarget, 2400)
  assert.equal(d.chapters[0].storyDay, 7)
  assert.deepEqual(d.chapters[0].characterIds, [5])
  assert.equal(d.volumes?.length, 1)
  assert.equal(d.characters?.length, 1)
})

test('kind:project 回导：全表都认，不再把 worldDims 丢进 skipped', () => {
  const r = parseProjectJson(JSON.stringify(projectPayload()))
  assert.equal(r.ok, true)
  if (!r.ok) return
  assert.deepEqual(r.data.skipped, [])
  assert.equal(r.data.tables.worldDims?.length, 1)
  assert.equal(r.data.gid, 'aaaaaaaa-1111-4111-8111-111111111111')
})

test('schema:1 互操作文件仍能读，方向为空', () => {
  const r = parseProjectJson(
    JSON.stringify({
      schema: 1,
      project: { title: '互操作书', genreGroup: '都市', subGenres: [], targetWords: 100000 },
      chapters: [{ index: 1, title: '开端', content: '正文' }],
    }),
  )
  assert.equal(r.ok, true)
  if (!r.ok) return
  assert.equal(r.data.format, 'interop')
  assert.equal(r.data.direction, undefined)
  assert.equal(r.data.chapters[0].status, 'done')
})

test('schema:1 互操作文件：顶层 volumes 回读并保留四件事与区间', () => {
  const r = parseProjectJson(
    JSON.stringify({
      schema: 1,
      project: { title: '互操作书', genreGroup: '都市', subGenres: [], targetWords: 100000 },
      chapters: [{ index: 1, title: '开端', content: '正文' }],
      volumes: [
        { index: 1, order: 1, title: '第一卷', goal: '立足', conflict: '排挤', climax: '夺魁', hook: '秘境', fromChapter: 1, toChapter: 10 },
      ],
    }),
  )
  assert.equal(r.ok, true)
  if (!r.ok) return
  assert.equal(r.data.format, 'interop')
  assert.equal(r.data.volumes?.length, 1)
  const v = r.data.volumes![0]
  assert.equal(v.goal, '立足')
  assert.equal(v.conflict, '排挤')
  assert.equal(v.climax, '夺魁')
  assert.equal(v.hook, '秘境')
  assert.equal(v.fromChapter, 1)
  assert.equal(v.toChapter, 10)
})

test('schema:1 互操作文件：细纲字段解析回读', () => {
  const r = parseProjectJson(
    JSON.stringify({
      schema: 1,
      project: { title: '互操作书', genreGroup: '都市', subGenres: [], targetWords: 100000 },
      chapters: [
        {
          index: 1,
          title: '开端',
          content: '正文',
          goal: '入局',
          conflict: '被追杀',
          hookType: '危机悬置',
          pleasureType: '解谜',
          characterIds: [3],
          wordTarget: 2200,
          storyDay: 3,
        },
      ],
    }),
  )
  assert.equal(r.ok, true)
  if (!r.ok) return
  const c = r.data.chapters[0]
  assert.equal(c.goal, '入局')
  assert.equal(c.conflict, '被追杀')
  assert.equal(c.hookType, '危机悬置')
  assert.equal(c.pleasureType, '解谜')
  assert.deepEqual(c.characterIds, [3])
  assert.equal(c.wordTarget, 2200)
  assert.equal(c.storyDay, 3)
})

test('既不是 kind:project 也不是 schema:1 时明确拒绝', () => {
  const r = parseProjectJson(JSON.stringify({ project: { title: 'x' } }))
  assert.equal(r.ok, false)
  if (r.ok) return
  assert.match(r.reason, /kind:project/)
})

test('全表导入：gid 保留、人物引用重映射、同包再导不新建第二本', async () => {
  const parsed = parseProjectJson(JSON.stringify(projectPayload()))
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return

  const before = await db.projects.where('gid').equals('aaaaaaaa-1111-4111-8111-111111111111').count()
  assert.equal(before, 0)
  const first = await importProjectData(parsed.data)
  assert.equal(first.created, true)
  assert.ok(first.imported >= 5, `至少项目 + 方向 + 人物 + 卷 + 章节，实际 ${first.imported}`)
  assert.equal(first.keyed, 1, '方向是 projectId 主键，应落 1 张')

  const project = await db.projects.get(first.projectId)
  assert.equal(project?.gid, 'aaaaaaaa-1111-4111-8111-111111111111', '项目 gid 必须原样保留')
  assert.equal(project?.title, '规则怪谈物业')

  const ch = await db.chapters.where('projectId').equals(first.projectId).first()
  assert.ok(ch)
  assert.equal(ch?.gid, 'cccccccc-1111-4111-8111-111111111111', '章节 gid 要保留，重导才认得出')
  const char = await db.characters.where('projectId').equals(first.projectId).first()
  assert.ok(char)
  assert.deepEqual(ch?.characterIds, [char!.id], '细纲里的人物 id 必须换成本地新 id')

  const dir = await db.direction.get(first.projectId)
  assert.equal(dir?.pov, '第一人称')
  assert.equal(dir?.gid, 'dddddddd-1111-4111-8111-111111111111')

  const second = await importProjectData(parsed.data)
  assert.equal(second.created, false, '同一个 gid 再导必须并入原书')
  assert.equal(second.projectId, first.projectId)
  assert.equal(second.imported, 0, '已有同 gid 的行只补不覆盖')
  assert.ok(second.skipped >= 5)
  assert.equal(await db.projects.where('gid').equals(project!.gid!).count(), 1, '项目库不能出现第二本')
  await db.outbox.clear()
})
