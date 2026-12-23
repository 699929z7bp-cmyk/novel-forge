import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ADMIT_SCORE,
  RISK_LIST,
  clamp25,
  clusterScans,
  emptyBoard,
  emptyScan,
  filledScans,
  gapToAdmit,
  normalizeBoard,
  ringTotal,
  topicGate,
} from '../src/lib/topicBoard'

const board = (rings: [number, number, number, number], scans = 0, risks = 0) => ({
  ...emptyBoard(1),
  rings: { topic: rings[0], selling: rings[1], competition: rings[2], compliance: rings[3] },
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

test('ringTotal：四环相加，缺字段按 0 算', () => {
  assert.equal(ringTotal({ topic: 20, selling: 20, competition: 20, compliance: 20 }), 80)
  assert.equal(ringTotal(undefined), 0)
  assert.equal(ringTotal({ topic: 25, selling: 0, competition: 0, compliance: 0 }), 25)
})

test('normalizeBoard：脏数据不崩，未知避雷与超长扫榜被裁掉', () => {
  const raw = {
    rings: { topic: 99, selling: -3, competition: 'x', compliance: 7.6 },
    scans: Array.from({ length: 70 }, (_, i) => ({ book: `b${i}` })),
    risks: ['题材已过时', '这条不在清单里', 42],
    updatedAt: 123,
  }
  const b = normalizeBoard(raw, 9)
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

test('准入：79 分差 1 分不准入，80 分且证据齐才准入', () => {
  const ev = { benchmarkCount: 2, pitchLen: 20 }
  const low = topicGate(board([20, 20, 20, 19], 3, 1), ev)
  assert.equal(low.counts.score, 79)
  assert.equal(low.ok, false)
  assert.equal(low.items.find((i) => i.key === 'score')!.ok, false)

  const ok = topicGate(board([20, 20, 20, 20], 3, 1), ev)
  assert.equal(ok.counts.score, 80)
  assert.equal(ok.ok, true)
  assert.equal(ok.done, ok.total)
})

test('准入：五项逐一卡，缺一项就不准入', () => {
  const full = board([25, 25, 25, 25], 3, 1)
  assert.equal(topicGate(full, { benchmarkCount: 2, pitchLen: 15 }).ok, true)
  assert.equal(topicGate(full, { benchmarkCount: 2, pitchLen: 14 }).ok, false, '卖点 14 字不够')
  assert.equal(topicGate(full, { benchmarkCount: 1, pitchLen: 15 }).ok, false, '对标 1 本不够')
  assert.equal(topicGate(board([25, 25, 25, 25], 2, 1), { benchmarkCount: 2, pitchLen: 15 }).ok, false, '扫榜 2 条不够')
  assert.equal(topicGate(board([25, 25, 25, 25], 3, 0), { benchmarkCount: 2, pitchLen: 15 }).ok, false, '避雷 0 条不够')
  const g = topicGate(board([25, 25, 25, 25], 2, 1), { benchmarkCount: 2, pitchLen: 15 })
  assert.equal(g.done, 4)
  assert.equal(g.total, 5)
  assert.match(g.items.find((i) => i.key === 'scans')!.label, /当前 2/)
})

test('差多少分：封顶 0，不低于准入线外溢', () => {
  assert.equal(gapToAdmit(0), ADMIT_SCORE)
  assert.equal(gapToAdmit(79), 1)
  assert.equal(gapToAdmit(80), 0)
  assert.equal(gapToAdmit(120), 0)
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
