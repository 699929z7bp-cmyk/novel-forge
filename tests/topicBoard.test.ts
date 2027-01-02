import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  RISK_KEYS,
  RISK_LIST,
  clamp25,
  clusterScans,
  emptyBoard,
  emptyScan,
  filledScans,
  normalizeBoard,
  riskKeyOf,
  riskText,
  topicGate,
} from '../src/lib/topicBoard'

/** 避雷现在存 key：helper 也用 key 构造，别再拿 RISK_LIST 里的对象直接塞 */
const board = (scans = 0, risks = 0) => ({
  ...emptyBoard(1),
  scans: Array.from({ length: scans }, (_, i) => ({ ...emptyScan(), book: `书${i}` })),
  risks: RISK_KEYS.slice(0, risks),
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
  // 旧文案「题材已过时」迁成 key，认不出的与数字都剔掉
  assert.deepEqual(b.risks, ['stale'])
  assert.equal(b.updatedAt, 123)
  assert.equal(b.projectId, 9)
  // 缺字段也不能抛
  assert.deepEqual(normalizeBoard(null, 3), emptyBoard(3))
})

test('避雷按 key 存：改文案不让勾选失效，旧文案还能认', () => {
  // 新数据：key 原样通过，重复的去掉
  const fromKeys = normalizeBoard({ risks: ['stale', 'stale', 'late-payoff'] }, 1)
  assert.deepEqual(fromKeys.risks, ['stale', 'late-payoff'])
  // 旧数据：文案反查成 key（这两条正是旧项目里最常见的值）
  const fromText = normalizeBoard({ risks: ['爽点太晚', '更新必崩'] }, 1)
  assert.deepEqual(fromText.risks, ['late-payoff', 'update-collapse'])
  // 认不出的、非字符串、空白一律不进库
  assert.deepEqual(normalizeBoard({ risks: ['随便写的', 7, '  ', null] }, 1).risks, [])
  // 边界：known key、known 文案、脏值
  assert.equal(riskKeyOf('stale'), 'stale')
  assert.equal(riskKeyOf(' 题材已过时 '), 'stale')
  assert.equal(riskKeyOf('不存在'), null)
  assert.equal(riskKeyOf(42), null)
  // key → 人话；认不出的 key 原样返回（不让界面出现空白 chip）
  assert.equal(riskText('stale'), '题材已过时')
  assert.equal(riskText('brand-new-key'), 'brand-new-key')
  // 12 条 key 互不重复，否则勾一个亮两个
  assert.equal(RISK_LIST.length, 12)
  assert.equal(new Set(RISK_KEYS).size, 12)
})

test('扫榜计数：只有书名算填了', () => {
  const list = [{ ...emptyScan(), book: 'A' }, { ...emptyScan(), book: '  ' }, { ...emptyScan(), genre: '玄幻' }]
  assert.equal(filledScans(list), 1)
})

test('准入：四条证据，缺一条就不准入', () => {
  const ev = { benchmarkCount: 2, pitchLen: 20 }
  assert.equal(topicGate(board(3, 1), ev).ok, true)
  assert.equal(topicGate(board(3, 1), { benchmarkCount: 2, pitchLen: 19 }).ok, false, '卖点 19 字不够')
  assert.equal(topicGate(board(3, 1), { benchmarkCount: 1, pitchLen: 20 }).ok, false, '对标 1 本不够')
  assert.equal(topicGate(board(2, 1), ev).ok, false, '扫榜 2 条不够')
  assert.equal(topicGate(board(3, 0), ev).ok, false, '避雷 0 条不够')
})

test('准入：四条都是可数的证据，不再有分数项', () => {
  const g = topicGate(board(2, 1), { benchmarkCount: 2, pitchLen: 20 })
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
  assert.deepEqual(g.counts, { scans: 2, benchmarks: 2, selling: 20, risks: 1 })
})

test('准入：旧数据里的四环分数不影响判定', () => {
  const full = { ...board(3, 1), rings: { topic: 0, selling: 0, competition: 0, compliance: 0 } }
  assert.equal(topicGate(full, { benchmarkCount: 2, pitchLen: 20 }).ok, true, '四环归零也不该拦住证据齐的项目')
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
