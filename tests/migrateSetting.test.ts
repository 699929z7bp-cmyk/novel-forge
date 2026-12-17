import test from 'node:test'
import assert from 'node:assert/strict'
import { factionNameOf, planWorldDimMerge } from '../src/lib/migrateSetting'

const dim = (over: Partial<Parameters<typeof planWorldDimMerge>[0][number]> = {}) => ({
  id: 1,
  projectId: 1,
  dimension: '势力',
  content: '青云宗\n正道宗门，剑修一脉',
  revealVolume: 1,
  order: 2,
  createdAt: 100,
  ...over,
})

test('势力维迁移：同名势力把内容并进 stance，并把维度行删掉', () => {
  const plan = planWorldDimMerge([dim()], [{ id: 9, projectId: 1, name: '青云宗', stance: '东域' }])
  assert.deepEqual(plan.deletes, [1])
  assert.equal(plan.creates.length, 0)
  assert.equal(plan.updates.length, 1)
  assert.match(plan.updates[0].stance, /东域/)
  assert.match(plan.updates[0].stance, /正道宗门/)
})

test('势力维迁移：没有同名势力就建一条草稿，名字取内容第一行', () => {
  const plan = planWorldDimMerge([dim({ id: 3, content: '临江物业\n欠费三年' })], [])
  assert.deepEqual(plan.deletes, [3])
  assert.equal(plan.creates.length, 1)
  const c = plan.creates[0]
  assert.equal(c.name, '临江物业')
  assert.match(c.ideology, /欠费三年/)
  assert.equal(c.revealVolume, 1)
  assert.equal(c.type, '其他')
  assert.ok(c.note.includes('迁移'))
})

test('势力维迁移：空内容只删维度，不建一条空势力去污染势力库', () => {
  const plan = planWorldDimMerge([dim({ id: 4, content: '   ' })], [])
  assert.deepEqual(plan.deletes, [4])
  assert.equal(plan.creates.length, 0)
  assert.equal(plan.updates.length, 0)
})

test('势力维迁移：重复跑不叠加同一段文字', () => {
  const first = planWorldDimMerge([dim()], [])
  const created = first.creates[0]
  // 假装第一次迁移已经把内容写进 stance 了
  const second = planWorldDimMerge([dim()], [{ id: 11, projectId: 1, name: created.name, stance: created.ideology }])
  assert.equal(second.updates.length, 0, '同一段已经并过，不该再并一次')
  assert.equal(second.creates.length, 0)
  assert.deepEqual(second.deletes, [1])
})

test('势力维迁移：只动「势力」，别的维度原样留着', () => {
  const plan = planWorldDimMerge(
    [dim({ id: 5, dimension: '地理', content: '江边小城' }), dim({ id: 6, dimension: '规则', content: '夜班不能回头' })],
    [],
  )
  assert.deepEqual(plan.deletes, [])
  assert.equal(plan.creates.length, 0)
})

test('势力名：首行截断到 24 字，空内容给「未命名势力」', () => {
  assert.equal(factionNameOf('青云宗\n第二行'), '青云宗')
  assert.equal(factionNameOf(''), '未命名势力')
  assert.equal(factionNameOf('一'.repeat(40)).length, 24)
})
