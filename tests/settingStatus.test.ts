import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db } from '../src/db/db'
import { EMPTY_FACTS, settingStatus } from '../src/lib/settingStatus'
import { clampVolume, clampVolumes, isVolumeKey } from '../src/lib/volume'
import { listSettingTrash, restoreSetting, trashSetting } from '../src/lib/trash'
import { makeProject } from './support'

const base = (over: Partial<Parameters<typeof settingStatus>[0]> = {}) => ({
  ...EMPTY_FACTS,
  ...over,
})

test('设定完成度：空库 0/8，八组都在', () => {
  const s = settingStatus(base())
  assert.equal(s.score, 0)
  assert.equal(s.total, 8)
  assert.equal(s.groups.length, 8)
  assert.equal(s.gaps, 8)
  assert.equal(s.complete, false)
  assert.equal(s.unmarked, 0)
})

test('设定完成度：一次建六维但内容空着，世界观不算填（0/4），不能与勾同时出现', () => {
  const s = settingStatus(
    base({
      world: [
        { dimension: '地理', content: '', revealVolume: null },
        { dimension: '势力', content: '', revealVolume: null },
        { dimension: '历史', content: '', revealVolume: null },
        { dimension: '规则', content: '', revealVolume: null },
        { dimension: '经济', content: '', revealVolume: null },
        { dimension: '日常质感', content: '', revealVolume: null },
      ],
    }),
  )
  const world = s.groups.find((g) => g.key === 'world')!
  assert.equal(world.n, 6, '行还在，条数是 6')
  assert.equal(world.done, 0)
  assert.equal(world.total, 4)
  assert.equal(world.filled, false, '有行不等于写了内容')
  assert.equal(s.score, 0)
})

test('设定完成度：四维有内容 + 四个功能位 + 六问齐 + 势力有名 = 4/8', () => {
  const s = settingStatus(
    base({
      world: [
        { dimension: '地理', content: '江边小城', revealVolume: 1 },
        { dimension: '历史', content: '二十年前的大水', revealVolume: 1 },
        { dimension: '规则', content: '夜班不能回头', revealVolume: 1 },
        { dimension: '经济', content: '物业费欠了三年', revealVolume: 1 },
      ],
      characters: ['主角', '主要对手', '助力者', '情感线'].map((role) => ({ name: '某人', role })),
      goldenFingers: [
        {
          name: '夜班表',
          ability: 'a',
          boundary: 'b',
          cost: 'c',
          growthPath: 'd',
          failCondition: 'e',
          counter: 'f',
          revealVolume: 1,
        },
      ],
      factions: [{ name: '物业', revealVolume: null }],
    }),
  )
  const world = s.groups.find((g) => g.key === 'world')!
  assert.equal(world.done, 4)
  assert.equal(world.filled, true)
  assert.equal(s.groups.find((g) => g.key === 'characters')!.done, 4)
  assert.equal(s.score, 4)
  assert.equal(s.gaps, 4)
  // 世界观 4 条 + 金手指 1 条 + 势力 1 条都没标卷 / 标了：只有势力这条没标
  assert.equal(s.unmarked, 1)
})

test('设定完成度：缺的那几维会点名，不是只说「差 1」', () => {
  const s = settingStatus(base({ world: [{ dimension: '地理', content: '有', revealVolume: null }] }))
  const world = s.groups.find((g) => g.key === 'world')!
  assert.match(world.note, /历史/)
  assert.match(world.note, /规则/)
  assert.match(world.note, /经济/)
  assert.equal(s.groups.find((g) => g.key === 'characters')!.filled, false)
})

test('卷次清洗：负数 / 0 / 小数 / 空值都收口', () => {
  assert.equal(clampVolume(-1), null)
  assert.equal(clampVolume(0), null)
  assert.equal(clampVolume(1.5), 1)
  assert.equal(clampVolume('3'), 3)
  assert.equal(clampVolume(''), null)
  assert.equal(clampVolume(null), null)
  assert.equal(clampVolume(Number.NaN), null)
  assert.equal(isVolumeKey('revealVolume'), true)
  assert.equal(isVolumeKey('volume'), true)
  assert.equal(isVolumeKey('name'), false)
  const row = clampVolumes({ name: 'x', revealVolume: -2, other: 3 })
  assert.equal(row.revealVolume, null)
  assert.equal(row.other, 3)
})

test('设定回收站：删一条名词 → 能看到 → 恢复后字段齐全且沿用原 id', async () => {
  const projectId = (await db.projects.add(makeProject())) as number
  const now = Date.now()
  const id = (await db.terms.add({
    projectId,
    name: '临江新村',
    type: '地名',
    definition: '主角住的小区',
    aliases: ['临江', '新村'],
    related: '李剑',
    status: '已登场',
    firstChapter: 1,
    note: '物业欠费',
    createdAt: now,
    updatedAt: now,
  })) as number

  const trashId = await trashSetting('terms', { id, projectId })
  assert.ok(trashId, '删除必须返回回收站记录 id')
  assert.equal(await db.terms.get(id), undefined, '源表里已经没了')

  const list = await listSettingTrash(projectId)
  assert.equal(list.length, 1)
  assert.equal(list[0].table, 'terms')
  assert.match(list[0].label, /临江新村/)
  assert.match(list[0].label, /地名/)

  const restored = await restoreSetting(trashId as number)
  assert.equal(restored, 'terms')
  const row = await db.terms.get(id)
  assert.ok(row, '恢复时优先沿用原 id，引用不会断')
  assert.equal(row!.name, '临江新村')
  assert.deepEqual(row!.aliases, ['临江', '新村'])
  assert.equal(row!.status, '已登场')
  assert.equal((await listSettingTrash(projectId)).length, 0)
})

test('设定回收站：原 id 被占用时作为新行恢复，内容不丢', async () => {
  const projectId = (await db.projects.add(makeProject())) as number
  const now = Date.now()
  const id = (await db.numericFacts.add({
    projectId,
    name: '楼栋',
    value: 7,
    unit: '栋',
    note: '',
    createdAt: now,
    updatedAt: now,
  })) as number
  const trashId = await trashSetting('numericFacts', { id, projectId })
  // 占回原 id：模拟另一台设备推回同一条
  await db.numericFacts.add({
    projectId,
    id,
    name: '别的条目',
    value: 1,
    unit: '',
    note: '',
    createdAt: now,
    updatedAt: now,
  })
  await restoreSetting(trashId as number)
  const rows = await db.numericFacts.where('projectId').equals(projectId).toArray()
  assert.equal(rows.length, 2)
  assert.ok(rows.some((r) => r.name === '楼栋' && r.value === 7), '内容要回来')
})
