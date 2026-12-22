/**
 * 关系回收站（B4）：关系删了要能原样回来。
 *
 * 一条边带着类型、建立章和一句说明——这三样是作者想过的结果，
 * 重填不是「再点一次」，是「重新想一遍」。所以这里守三条：
 *   1 删 = 整行搬进设定回收站，关系表里真的没有它了；
 *   2 恢复 = 同一个 id 回到原位，type / sinceChapter / note 一字不差；
 *   3 原 id 被别人占了（云端同步插了新行）→ 换 gid 插回来，内容不丢。
 */
import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db, now } from '../src/db/db'
import { restoreSetting, settingTableLabel, trashSetting } from '../src/lib/trash'
import { makeProject } from './support'

const reset = async () => {
  await db.relations.clear()
  await db.settingTrash.clear()
}

const seed = async () => {
  const projectId = (await db.projects.add(makeProject())) as number
  const fromId = (await db.characters.add({
    projectId, name: '顾长风', aliases: [], role: '主角',
    appearance: '', personality: '', want: '', obstacle: '', background: '',
    relationCurve: '', catchphrase: '', keepsake: '', faction: '', arc: '', firstChapter: 1,
    createdAt: now(), updatedAt: now(),
  })) as number
  const toId = (await db.characters.add({
    projectId, name: '沈砚', aliases: [], role: '主要对手',
    appearance: '', personality: '', want: '', obstacle: '', background: '',
    relationCurve: '', catchphrase: '', keepsake: '', faction: '', arc: '', firstChapter: 2,
    createdAt: now(), updatedAt: now(),
  })) as number
  const relId = (await db.relations.add({
    projectId, fromId, toId, type: '敌对', sinceChapter: 7,
    note: '雪夜那一刀之后，两人再没说过话。',
    createdAt: now(), updatedAt: now(),
  })) as number
  return { projectId, fromId, toId, relId }
}

test('关系的界面名字叫「关系」', () => {
  assert.equal(settingTableLabel('relations'), '关系')
})

test('删一条关系：关系表清空，回收站里躺着整行（含类型/章号/说明）', async () => {
  await reset()
  const { projectId, relId } = await seed()
  const trashId = await trashSetting('relations', { id: relId, projectId }, '顾长风 → 沈砚 · 敌对')
  assert.ok(trashId, '应该拿到回收站主键')

  assert.equal(await db.relations.count(), 0, '关系表里不能再有它')
  const entry = await db.settingTrash.get(trashId as number)
  assert.ok(entry)
  assert.equal(entry!.table, 'relations')
  assert.equal(entry!.rowId, relId, '原主键要留着，恢复时才能回原位')
  assert.equal(entry!.label, '顾长风 → 沈砚 · 敌对', '回收站里要认得出是哪条边')
  assert.equal(entry!.snapshot.type, '敌对')
  assert.equal(entry!.snapshot.sinceChapter, 7)
  assert.equal(entry!.snapshot.note, '雪夜那一刀之后，两人再没说过话。')
})

test('回收站那一行不长出两个「关系」', async () => {
  await reset()
  const { projectId, relId } = await seed()
  const trashId = await trashSetting('relations', { id: relId, projectId }, '顾长风 → 沈砚 · 敌对')
  const entry = await db.settingTrash.get(trashId as number)
  // 设定页那行 = label + 「关系 · 剩 7 天」，关系只能由面板补一次
  const line = `${entry!.label} · ${settingTableLabel(entry!.table)} · 剩 7 天`
  assert.equal(line, '顾长风 → 沈砚 · 敌对 · 关系 · 剩 7 天')
  assert.equal(line.split('关系').length - 1, 1, '「关系」出现两次就是拼重了')
})

test('恢复：同一个 id 回原位，三个字段一字不差', async () => {
  await reset()
  const { projectId, relId, fromId, toId } = await seed()
  const trashId = await trashSetting('relations', { id: relId, projectId })
  const before = await db.settingTrash.get(trashId as number)

  const table = await restoreSetting(trashId as number)
  assert.equal(table, 'relations', '要告诉调用方恢复的是哪张表')

  assert.equal(await db.settingTrash.count(), 0, '恢复后回收站里不留副本')
  const back = await db.relations.get(relId)
  assert.ok(back, '应该回到原来的 id')
  assert.equal(back!.fromId, fromId)
  assert.equal(back!.toId, toId)
  assert.equal(back!.type, before!.snapshot.type)
  assert.equal(back!.sinceChapter, before!.snapshot.sinceChapter)
  assert.equal(back!.note, before!.snapshot.note)
  assert.equal(back!.gid, before!.snapshot.gid, 'gid 也要沿用，否则别的设备会认成两条')
})

test('原 id 被占用：换新 gid 插回来，内容不丢', async () => {
  await reset()
  const { projectId, relId, fromId, toId } = await seed()
  const trashId = await trashSetting('relations', { id: relId, projectId })
  // 模拟别的设备同步下来一条，抢到了同一个自增号
  await db.relations.add({
    projectId, fromId, toId, type: '盟友', sinceChapter: null, note: '另一台机器写的',
    createdAt: now(), updatedAt: now(),
  })
  const taken = await db.relations.toArray()
  assert.equal(taken.length, 1)

  await restoreSetting(trashId as number)
  const all = await db.relations.toArray()
  assert.equal(all.length, 2, '两条都在，不覆盖')
  const restored = all.find((r) => r.note.includes('雪夜'))
  assert.ok(restored, '恢复的那条还在')
  assert.notEqual(restored!.gid, taken[0].gid, 'gid 必须换新，不能两条同 gid')
  assert.equal(restored!.sinceChapter, 7)
})

test('彻底删：回收站清掉，关系表也不会回来', async () => {
  await reset()
  const { projectId, relId } = await seed()
  const trashId = await trashSetting('relations', { id: relId, projectId })
  await db.settingTrash.delete(trashId as number)
  assert.equal(await db.settingTrash.count(), 0)
  assert.equal(await db.relations.count(), 0)
})
