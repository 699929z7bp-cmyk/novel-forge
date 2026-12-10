import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db } from '../src/db/db'
import { deleteProject } from '../src/lib/projects'
import { buildBackup } from '../src/lib/backup'
import { makeProject } from './support'

test('势力表随项目级联删除，且条目进备份包', async () => {
  const projectId = (await db.projects.add(makeProject())) as number
  const now = Date.now()
  await db.factions.add({
    projectId,
    name: '青云宗',
    type: '宗门',
    ideology: '剑修一脉',
    stance: '正道·东域',
    allies: ['盟友盟'],
    enemies: ['魔教'],
    members: '主角、长老三人',
    note: '',
    revealVolume: null,
    order: 1,
    createdAt: now,
    updatedAt: now,
  })
  assert.equal(await db.factions.count(), 1)

  const backup = await buildBackup()
  assert.ok(Array.isArray(backup.data.factions), '势力表必须出现在备份清单里')

  await deleteProject(projectId)
  assert.equal(await db.factions.count(), 0, '删项目时势力条目必须一起清掉，不留孤儿')
})