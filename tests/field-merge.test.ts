import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mergeFields, stampFields } from '../src/lib/fieldMerge'

test('字段级合并：本机整行更新，但只保住自己改过的字段', () => {
  const local = {
    pov: '第三人称限知',
    tone: '悬疑压迫',
    updatedAt: 300,
    fieldAt: { pov: 250, tone: 100 },
  }
  const remote = {
    pov: '第一人称',
    tone: '轻松日常',
    updatedAt: 200,
    __at: { pov: 100, tone: 180 },
  }
  const m = mergeFields(local, remote, 300, 200)
  assert.equal(m.payload.pov, '第三人称限知', '本机 250 改的视角不能被云端 100 的旧值顶掉')
  assert.equal(m.payload.tone, '轻松日常', '云端 180 改的基调要落下来')
  assert.deepEqual(m.remoteWins, ['tone'])
  assert.deepEqual(m.localWins, ['pov'])
  assert.equal(m.fieldAt.pov, 250)
  assert.equal(m.fieldAt.tone, 180)
})

test('字段级合并：同一字段远端更晚，远端赢', () => {
  const m = mergeFields(
    { pov: '第一人称', updatedAt: 100, fieldAt: { pov: 100 } },
    { pov: '第三人称全知', updatedAt: 90, __at: { pov: 150 } },
    100,
    90,
  )
  assert.equal(m.payload.pov, '第三人称全知')
  assert.deepEqual(m.remoteWins, ['pov'])
})

test('字段级合并：没有时间戳的老数据退回整行比新旧', () => {
  const local = { title: '本机新标题', updatedAt: 300 }
  const remote = { title: '云端旧标题', updatedAt: 100 }
  const m = mergeFields(local, remote, 300, 100)
  assert.equal(m.payload.title, '本机新标题')
  assert.deepEqual(m.remoteWins, [])
})

test('stampFields：只给改过的键打时间，旧键保留', () => {
  const at = stampFields({ pov: 100 }, ['tone'], 200)
  assert.deepEqual(at, { pov: 100, tone: 200 })
})
