/**
 * 只读分享（D2）与批注（D3）的本机行为。
 *
 * 这条用例守的是四个承诺，写进界面文案了，就必须有用例：
 *   1) 快照冻结：发出去之后改原稿，链接里的内容不变；
 *   2) 作废即打不开，且理由说得清（不是白屏）；
 *   3) token 只出现一次身份：不能拿到项目 id 或本地行 id；
 *   4) 批注挂在「节 + 条目名」上，勾掉后不再算未处理，删掉就真没了。
 */
import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db } from '../src/db/db'
import { buildBibleDoc, loadBibleInput } from '../src/lib/export/bible'
import {
  addShareNote,
  createShare,
  deleteShareNote,
  listShareNotes,
  listShares,
  loadShare,
  newShareToken,
  openNoteCount,
  resolveShareNote,
  revokeShare,
  SHARE_DOC_VERSION,
} from '../src/lib/share'
import { makeProject } from './support'

const setup = async () => {
  const projectId = await db.projects.add(makeProject({ title: '青蚨记' }))
  await db.terms.add({
    projectId,
    name: '青蚨',
    type: '物品',
    definition: '会飞的铜钱',
    aliases: [],
    revealVolume: null,
    note: '',
    createdAt: Date.now(),
    updatedAt: Date.now(),
  } as never)
  return projectId
}

test('分享：token 够长且只用不会看错的字符', () => {
  const t = newShareToken()
  assert.equal(t.length, 16)
  assert.match(t, /^[2-9a-hj-km-np-z]+$/)
  assert.notEqual(newShareToken(), t, '两次不能撞（撞了就是覆盖别人的链接）')
})

test('分享：建出来是冻结的快照，改原稿不影响链接内容', async () => {
  const projectId = await setup()
  const { row, doc } = await createShare(projectId, '作者')
  assert.equal(doc.sections.length > 0, true)
  assert.equal(row.docVersion, SHARE_DOC_VERSION)

  // 改原稿：名词改名
  const term = (await db.terms.where('projectId').equals(projectId).toArray())[0]
  await db.terms.update(term.id!, { name: '青蚨钱' })

  const loaded = await loadShare(row.token)
  assert.equal(loaded.ok, true)
  if (!loaded.ok) return
  const titles = loaded.doc.sections.flatMap((s) =>
    s.blocks.flatMap((b) => (b.kind === 'items' ? b.items.map((i) => i.title) : [])),
  )
  assert.ok(titles.includes('青蚨'), '快照里还是发货那一刻的名字')
  assert.ok(!titles.includes('青蚨钱'), '原稿的新名字不该出现在老链接里')
})

test('分享：快照里不能带项目 id / 本地行 id（只有 token 能对上人）', async () => {
  const projectId = await setup()
  const { row } = await createShare(projectId, '作者')
  assert.equal(row.token.length, 16)
  // doc 里不该出现 projectId 这类身份字段
  assert.ok(!/"projectId"/.test(row.doc), '快照 JSON 里不该有 projectId')
  assert.ok(!/"gid"/.test(row.doc), '快照 JSON 里不该有 gid')
})

test('分享：作废之后打不开，理由是可辨认的 revoked', async () => {
  const projectId = await setup()
  const { row } = await createShare(projectId, '作者')
  await revokeShare(row.token)
  const loaded = await loadShare(row.token)
  assert.equal(loaded.ok, false)
  if (loaded.ok) return
  assert.equal(loaded.reason, 'revoked')
})

test('分享：不存在的 token 与坏掉的快照分别报 missing / broken', async () => {
  const miss = await loadShare('nope-nope-nope')
  assert.equal(miss.ok, false)
  if (!miss.ok) assert.equal(miss.reason, 'missing')

  const projectId = await setup()
  const { row } = await createShare(projectId, '作者')
  await db.shares.update(row.token, { doc: '{ 这不是 JSON' })
  const broken = await loadShare(row.token)
  assert.equal(broken.ok, false)
  if (!broken.ok) assert.equal(broken.reason, 'broken')
})

test('分享：一条设定都没有时拒绝生成（不给人一条空链接）', async () => {
  const emptyId = await db.projects.add(makeProject({ title: '空书' }))
  await assert.rejects(() => createShare(emptyId, '作者'), /还没有设定可分享/)
})

test('分享：列表按时间倒序，作废的也在（作者要能看见自己撤过哪条）', async () => {
  const projectId = await setup()
  const a = await createShare(projectId, '作者')
  await new Promise((r) => setTimeout(r, 5))
  const b = await createShare(projectId, '作者')
  await revokeShare(a.row.token)
  const list = await listShares(projectId)
  assert.equal(list.length, 2)
  assert.equal(list[0].token, b.row.token)
  assert.ok(list.some((r) => r.token === a.row.token && r.revokedAt))
})

test('批注：留一条 → 未处理计数 +1 → 勾掉 → 计数归零', async () => {
  const projectId = await setup()
  const { row } = await createShare(projectId, '作者')
  assert.equal(await openNoteCount(projectId), 0)

  const note = await addShareNote(row.token, { sectionId: 'terms', itemTitle: '青蚨' }, '  跟第三章对不上  ', '阿九')
  assert.ok(note)
  assert.equal(note!.text, '跟第三章对不上', '前后空格要去掉')
  assert.equal(note!.author, '阿九')
  assert.equal(await openNoteCount(projectId), 1)

  await resolveShareNote(note!.id!)
  assert.equal(await openNoteCount(projectId), 0)
  const rows = await listShareNotes(row.token)
  assert.equal(rows.length, 1, '勾掉不是删掉：批注要留着可回看')
  assert.equal(rows[0].resolved, true)
})

test('批注：空内容不写库（点两下不该多一条空批注）', async () => {
  const projectId = await setup()
  const { row } = await createShare(projectId, '作者')
  const note = await addShareNote(row.token, { sectionId: 'terms', itemTitle: '青蚨' }, '   ', '阿九')
  assert.equal(note, null)
  assert.equal((await listShareNotes(row.token)).length, 0)
})

test('批注：两位读者的批注按时间排在一起，删掉一条另一条还在', async () => {
  const projectId = await setup()
  const { row } = await createShare(projectId, '作者')
  const a = await addShareNote(row.token, { sectionId: 'terms', itemTitle: '青蚨' }, '名字太生僻', '阿九')
  await new Promise((r) => setTimeout(r, 5))
  const b = await addShareNote(row.token, { sectionId: 'terms', itemTitle: '青蚨' }, '建议加个读音', '老陈')
  const rows = await listShareNotes(row.token)
  assert.deepEqual(
    rows.map((r) => r.author),
    ['阿九', '老陈'],
  )
  await deleteShareNote(a!.id!)
  const left = await listShareNotes(row.token)
  assert.equal(left.length, 1)
  assert.equal(left[0].id, b!.id)
})

test('批注：署名为空时落成「读者」，不留空名字', async () => {
  const projectId = await setup()
  const { row } = await createShare(projectId, '作者')
  const note = await addShareNote(row.token, { sectionId: 'world', itemTitle: '' }, '整体很清楚', '')
  assert.equal(note!.author, '读者')
  assert.equal(note!.itemTitle, '', '整节批注的 itemTitle 就是空串')
})

test('分享：快照与当前库的一致性 —— 同一份数据建两次，正文段落数一致', async () => {
  const projectId = await setup()
  const a = buildBibleDoc((await loadBibleInput(projectId))!)
  const b = buildBibleDoc((await loadBibleInput(projectId))!)
  assert.deepEqual(
    a.sections.map((s) => s.title),
    b.sections.map((s) => s.title),
  )
})
