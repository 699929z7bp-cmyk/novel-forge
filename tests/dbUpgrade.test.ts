import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import Dexie from 'dexie'

/**
 * 升级回归：老用户库里已经有一本书，升到 v22 之后数据必须还在、新表必须建出来、
 * 被删掉的旧字段要把内容搬进备注而不是直接消失。
 *
 * 这条用例专门盯「stores() 漏抄某张表」这类事故 ——
 * Dexie 删表不会报错，只会安静地把数据清掉，等用户第二天打开发现书没了。
 * 这里只声明几张表造一个 v19 的库（版本号是 Dexie 判定的依据，不是表清单），
 * 再用应用自己的 db 打开同一个库，看它升上来之后读到的还是那本书。
 */
test('v19 老库升到 v22：老数据还在、删掉的字段搬进备注、「势力」维度进回收站', async () => {
  const old = new Dexie('novel-forge')
  old.version(19).stores({
    projects: '++id, &gid, title, updatedAt, universeId',
    terms: '++id, &gid, projectId, name',
    worldDims: '++id, &gid, projectId, order',
    factions: '++id, &gid, projectId, type',
    chapters: '++id, &gid, projectId, index',
    volumes: '++id, &gid, projectId, index',
  })
  await old.open()
  await old.table('projects').add({ gid: 'g-old-book', title: '老书', genreGroup: '玄幻', createdAt: 1, updatedAt: 1 })
  await old.table('terms').add({
    gid: 'g-old-term',
    projectId: 1,
    name: '青云宗',
    type: '组织',
    definition: '东域剑宗',
    status: '已登场',
    related: '李剑',
    firstChapter: 2,
    note: '原有备注',
  })
  await old.table('factions').add({
    gid: 'g-old-fac',
    projectId: 1,
    name: '青云宗',
    type: '宗门',
    allies: [],
    enemies: [],
    members: '李剑、王二',
    note: '',
    revealVolume: 1,
  })
  await old.table('chapters').add({ gid: 'g-old-ch', projectId: 1, index: 1, content: '青云宗的山门', createdAt: 1, updatedAt: 1 })
  // v24 之前的卷没有 order 字段：升级后按 index 回填展示序
  await old.table('volumes').add({
    gid: 'g-old-vol',
    projectId: 1,
    index: 2,
    title: '上卷',
    goal: '',
    conflict: '',
    climax: '',
    hook: '',
    createdAt: 1,
    updatedAt: 1,
  })
  // v21 之前世界观有「势力」这一维：这条要在 v22 里被搬进回收站
  await old.table('worldDims').add({
    gid: 'g-old-dim',
    projectId: 1,
    dimension: '势力',
    content: '东域三宗，青云宗为首',
    revealVolume: 1,
    order: 4,
    createdAt: 1,
    updatedAt: 1,
  })
  old.close()

  // 应用自己的 db 会在导入时按当前版本声明建实例；第一次操作才真正打开库
  const { db } = await import('../src/db/db')
  await db.open()

  assert.equal(await db.projects.count(), 1, '老书还在')
  const book = (await db.projects.toArray())[0]
  assert.equal(book.title, '老书')
  assert.equal(book.gid, 'g-old-book', 'gid 没被重写')
  assert.equal(await db.terms.count(), 1, '名词还在')
  assert.equal(await db.chapters.count(), 1, '正文还在')
  const oldCh = (await db.chapters.toArray())[0] as unknown as Record<string, unknown>
  assert.deepEqual(oldCh.tags, [], 'v26 回填章节标签空数组')
  assert.equal(oldCh.sideLine, '', 'v26 回填支线空串')
  assert.equal(oldCh.viewpoint, '', 'v26 回填视角空串')
  const oldVol = (await db.volumes.toArray())[0] as unknown as Record<string, unknown>
  assert.equal(oldVol.index, 2, '卷号还在')
  assert.equal(oldVol.order, 2, 'v24 回填展示序 order = index')
  // v25：卷扩展字段回填默认，老行缺省不崩
  assert.deepEqual(oldVol.characterIds, [], 'v25 回填人物空数组')
  assert.equal(oldVol.status, '规划中', 'v25 回填默认状态')
  assert.deepEqual(oldVol.tags, [], 'v25 回填标签空数组')
  assert.equal(oldVol.sideLines, '', 'v25 回填副线空串')
  assert.equal(oldVol.note, '', 'v25 回填备注空串')
  assert.equal(oldVol.storyDayFrom, null, 'v25 回填故事起点 null')
  assert.equal(oldVol.storyDayTo, null, 'v25 回填故事止点 null')

  // 删掉的三个字段不再存在，但内容搬进了备注 —— 作者填过的东西不能凭空消失
  const term = (await db.terms.toArray())[0] as unknown as Record<string, unknown>
  assert.equal('status' in term, false, 'status 已删')
  assert.equal('related' in term, false, 'related 已删')
  assert.equal('firstChapter' in term, false, 'firstChapter 已删')
  assert.match(String(term.note), /原有备注/)
  assert.match(String(term.note), /李剑/, '旧的「关联」搬进了备注')
  assert.match(String(term.note), /已登场/, '旧的「状态」搬进了备注')

  const fac = (await db.factions.toArray())[0] as unknown as Record<string, unknown>
  assert.equal('members' in fac, false, 'members 已删')
  assert.match(String(fac.note), /李剑、王二/, '旧的成员名单搬进了备注')

  // v22：世界观「势力」维度不该再出现在列表里，但内容要能在回收站找回
  assert.equal((await db.worldDims.toArray()).filter((w) => w.dimension === '势力').length, 0, '势力维度已从世界观移走')
  const trash = await db.settingTrash.toArray()
  const moved = trash.find((r) => r.table === 'worldDims')
  assert.ok(moved, '旧维度进了回收站')
  assert.match(String(moved!.snapshot.dimension), /势力/)
  assert.match(String(moved!.snapshot.content), /东域三宗/, '内容原样留在快照里')

  // 新表建出来、能写能读
  assert.equal(await db.settingRefs.count(), 0)
  assert.equal(await db.settingHistory.count(), 0)

  // 升级后立刻能建索引：老库里的正文和名词直接可用
  const { rebuildSettingRefs } = await import('../src/lib/settingIndex')
  const n = await rebuildSettingRefs(book.id!)
  assert.ok(n >= 1, `升级后重建应扫出引用，实际 ${n}`)
  const refs = await db.settingRefs.toArray()
  assert.equal(refs[0].sourceName, '青云宗')

  db.close()
})
