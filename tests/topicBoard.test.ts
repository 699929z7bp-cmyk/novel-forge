import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  RISK_LIST,
  clamp25,
  clusterScans,
  emptyBoard,
  emptyScan,
  filledScans,
  normalizeBoard,
  topicGate,
} from '../src/lib/topicBoard'

const board = (scans = 0, risks = 0) => ({
  ...emptyBoard(1),
  scans: Array.from({ length: scans }, (_, i) => ({ ...emptyScan(), book: `书${i}` })),
  risks: RISK_LIST.slice(0, risks),
})

test('clamp25：越界收敛、小数取整、非数字归 0', () => {
  assert.equal(clamp25(-5), 0)
  assert.equal(clamp25(30), 25)
  assert.equal(clamp25(12.6), 13)
  assert.equal(clamp25('18'), 18)
  assert.equal(clamp25(undefined), 0)
  assert.equal(clamp25('abc'), 0)
})

test('normalizeBoard：脏数据不崩，未知避雷与超长扫榜被裁掉', () => {
  const raw = {
    rings: { topic: 99, selling: -3, competition: 'x', compliance: 7.6 },
    scans: Array.from({ length: 70 }, (_, i) => ({ book: `b${i}` })),
    risks: ['题材已过时', '这条不在清单里', 42],
    updatedAt: 123,
  }
  const b = normalizeBoard(raw, 9)
  // 旧四环分数只做收敛，不再参与判定
  assert.deepEqual(b.rings, { topic: 25, selling: 0, competition: 0, compliance: 8 })
  assert.equal(b.scans.length, 60)
  assert.deepEqual(b.risks, ['题材已过时'])
  assert.equal(b.updatedAt, 123)
  assert.equal(b.projectId, 9)
  // 缺字段也不能抛
  assert.deepEqual(normalizeBoard(null, 3), emptyBoard(3))
})

test('扫榜计数：只有书名算填了', () => {
  const list = [{ ...emptyScan(), book: 'A' }, { ...emptyScan(), book: '  ' }, { ...emptyScan(), genre: '玄幻' }]
  assert.equal(filledScans(list), 1)
})

test('准入：四条证据，缺一条就不准入', () => {
  const ev = { benchmarkCount: 2, pitchLen: 15 }
  assert.equal(topicGate(board(3, 1), ev).ok, true)
  assert.equal(topicGate(board(3, 1), { benchmarkCount: 2, pitchLen: 14 }).ok, false, '卖点 14 字不够')
  assert.equal(topicGate(board(3, 1), { benchmarkCount: 1, pitchLen: 15 }).ok, false, '对标 1 本不够')
  assert.equal(topicGate(board(2, 1), ev).ok, false, '扫榜 2 条不够')
  assert.equal(topicGate(board(3, 0), ev).ok, false, '避雷 0 条不够')
})

test('准入：四条都是可数的证据，不再有分数项', () => {
  const g = topicGate(board(2, 1), { benchmarkCount: 2, pitchLen: 15 })
  assert.equal(g.total, 4)
  assert.equal(g.done, 3)
  assert.deepEqual(
    g.items.map((i) => i.key),
    ['scans', 'benchmarks', 'selling', 'risks'],
  )
  assert.equal(g.items.find((i) => i.key === 'scans')!.label, '扫榜 ≥ 3 条（当前 2）')
  assert.equal(g.items.find((i) => i.key === 'scans')!.has, 2)
  assert.equal(g.items.find((i) => i.key === 'scans')!.need, 3)
  // 任何一条都不许再出现「分」
  assert.ok(g.items.every((i) => !i.label.includes('分')), '证据文案不该出现分数')
  assert.deepEqual(g.counts, { scans: 2, benchmarks: 2, selling: 15, risks: 1 })
})

test('准入：旧数据里的四环分数不影响判定', () => {
  const full = { ...board(3, 1), rings: { topic: 0, selling: 0, competition: 0, compliance: 0 } }
  assert.equal(topicGate(full, { benchmarkCount: 2, pitchLen: 15 }).ok, true, '四环归零也不该拦住证据齐的项目')
  const high = { ...board(0, 0), rings: { topic: 25, selling: 25, competition: 25, compliance: 25 } }
  assert.equal(topicGate(high, { benchmarkCount: 0, pitchLen: 0 }).ok, false, '四环满分也不能顶替证据')
})

test('扫榜聚类：按题材计数降序，空题材与未填书名的跳过', () => {
  const list = [
    { ...emptyScan(), book: 'A', genre: '玄幻' },
    { ...emptyScan(), book: 'B', genre: '玄幻' },
    { ...emptyScan(), book: 'C', genre: '都市' },
    { ...emptyScan(), book: '', genre: '玄幻' },
    { ...emptyScan(), book: 'D', genre: '' },
  ]
  assert.deepEqual(clusterScans(list), [
    { genre: '玄幻', count: 2 },
    { genre: '都市', count: 1 },
  ])
})
