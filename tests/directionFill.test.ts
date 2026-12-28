import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { DirectionProfile } from '../src/db/types'
import { fillDirection } from '../src/lib/directionBrief'

/**
 * 方向行补齐：旧版本 / 导入的备份 / 半截写入缺字段时，
 * 方向页原来会直接崩在 likeWhat.length / discipline.map 上（整页错误边界）。
 */
test('缺字段的方向行补齐成空串，不再返回 undefined', () => {
  const partial = { projectId: 1, pov: '第三人称限知', updatedAt: 1 } as unknown as DirectionProfile
  const filled = fillDirection(partial)
  for (const k of ['structure', 'tone', 'style', 'mainPleasure', 'mainHook', 'likeWhat', 'different', 'oneLine', 'note'] as const) {
    assert.equal(filled[k], '', `${k} 应补成空串`)
  }
  assert.equal(filled.pov, '第三人称限知', '已填的字段原样保留')
  assert.equal(filled.discipline.length, 3, '纪律没填时给三格空位，页面按三格渲染')
})

test('非字符串字段（null / 数字）也按空串处理', () => {
  const weird = { projectId: 1, likeWhat: null, different: 3, discipline: 'x' } as unknown as DirectionProfile
  const filled = fillDirection(weird)
  assert.equal(filled.likeWhat, '')
  assert.equal(filled.different, '')
  assert.deepEqual(filled.discipline, ['', '', ''])
})

test('已经有值的行不被改写', () => {
  const ok = {
    projectId: 1,
    pov: '第一人称',
    structure: '双线并行',
    tone: '冷幽默',
    style: '口语短句',
    mainPleasure: '规则破解',
    mainHook: '悬念钩',
    likeWhat: '《某书》',
    different: '爽点在账本',
    oneLine: '一句话',
    discipline: ['a', 'b'],
    note: '记一笔',
    updatedAt: 1,
  } as DirectionProfile
  assert.deepEqual(fillDirection(ok), { ...ok })
})
