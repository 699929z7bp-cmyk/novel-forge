import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { benchmarkStats, homogeneity, SAMPLE_MIN } from '../src/lib/verify'
import { verifyChecks, verifyDone } from '../src/lib/verifyProgress'
import type { BenchmarkRow, Project } from '../db/types'

const row = (p: Partial<BenchmarkRow>): BenchmarkRow =>
  ({
    projectId: 1,
    title: '',
    author: '',
    words: 0,
    status: '连载',
    favorites: 0,
    firstOrder: 0,
    dailyWords: 0,
    chapterWords: 0,
    rating: 0,
    tags: [],
    blurb: '',
    opening: '',
    pitchClash: false,
    createdAt: 0,
    updatedAt: 0,
    ...p,
  })

/* ---------- benchmarkStats：小样本不下全职结论（P0-1） ---------- */

test('样本只有 2 本：sampleEnough=false，fullTimeSafe=false，第10名不伪造', () => {
  const s = benchmarkStats([row({ firstOrder: 500 }), row({ firstOrder: 200 })])
  assert.equal(s.count, 2)
  assert.equal(s.sampleEnough, false)
  assert.equal(s.fullTimeSafe, false)
  assert.equal(s.tenthFirstOrder, 0)
  // 中位数照算，但不能被当成全职依据
  assert.equal(s.medianFirstOrder, 350)
})

test('样本不足时即便中位数 ≥300 也不产出全职结论', () => {
  const s = benchmarkStats([row({ firstOrder: 800 }), row({ firstOrder: 600 })])
  assert.equal(s.sampleEnough, false)
  assert.equal(s.fullTimeSafe, false)
})

test('够样本且中位数 ≥300：sampleEnough=true，fullTimeSafe=true，第10名有真值', () => {
  const rows = Array.from({ length: 12 }, (_, i) => row({ firstOrder: 400 + i * 10 }))
  const s = benchmarkStats(rows)
  assert.equal(s.sampleEnough, true)
  assert.equal(s.fullTimeSafe, true)
  assert.ok(s.tenthFirstOrder > 0)
})

test('firstOrder=0（未录）不进中位数，也不污染第10名', () => {
  const rows = [row({ firstOrder: 0 }), row({ firstOrder: 500 }), row({ firstOrder: 300 })]
  const s = benchmarkStats(rows)
  assert.equal(s.medianFirstOrder, 400)
  assert.equal(s.sampleEnough, false)
})

test('一本首订都没填：hasFirstOrder=false（没采到，不是首订低）', () => {
  const s = benchmarkStats(Array.from({ length: 10 }, () => row({ firstOrder: 0 })))
  assert.equal(s.hasFirstOrder, false)
  assert.equal(s.fullTimeSafe, false)
})

test('有任一本填首订：hasFirstOrder=true', () => {
  const s = benchmarkStats([row({ firstOrder: 500 }), row({ firstOrder: 0 })])
  assert.equal(s.hasFirstOrder, true)
})

/* ---------- homogeneity ---------- */

test('同质化：卖点撞车计数与开篇撞车计数分别统计', () => {
  const project = { tags: ['系统'], opening: '系统激活' } as Project
  const rows = [
    row({ pitchClash: true, opening: '系统激活' }),
    row({ pitchClash: true, opening: '系统激活' }),
    row({ pitchClash: false, opening: '穿越重生' }),
  ]
  const h = homogeneity(project, rows)
  assert.equal(h.pitchClash, 2)
  assert.equal(h.openingCount, 2)
})

test('同质化：三项全 na 时 worst=na，不默认 safe', () => {
  const project = { tags: [], opening: '' } as Project
  const h = homogeneity(project, [])
  assert.equal(h.worst, 'na')
})

test('同质化分母：2 本标过 / 20 本台账 → 卖点 1 本 / 2 本，不拿全量当分母', () => {
  const project = { tags: ['系统'], opening: '系统激活' } as Project
  const rows = [
    row({ pitchClash: true, opening: '系统激活', manual: true }),
    row({ pitchClash: false, opening: '穿越重生', manual: true }),
    ...Array.from({ length: 18 }, () => row({})),
  ]
  const h = homogeneity(project, rows)
  assert.equal(h.pitchClash, 1)
  assert.equal(h.pitchSample, 2)
  assert.equal(h.openingCount, 1)
  assert.equal(h.openingSample, 2)
  // 分母是 2 不是 20：没标的 18 本既不算撞车，也不算「不撞车」
  assert.equal(h.openingLevel, 'safe')
})

test('同质化分母：一本都没标过时卖点写 na，不拿台账本数充样本', () => {
  const project = { tags: ['系统'], opening: '系统激活' } as Project
  const rows = Array.from({ length: 20 }, () => row({}))
  const h = homogeneity(project, rows)
  assert.equal(h.pitchSample, 0)
  assert.equal(h.openingSample, 0)
  assert.equal(h.pitchLevel, 'na')
  assert.equal(h.openingLevel, 'na')
})

/* ---------- verifyProgress：完成度单一真源（P1-3 / P1-4） ---------- */

const baseProject = {
  verdict: '',
  alternatives: [],
  verdictNote: '',
  opening: '',
} as Project

test('verifyDone：做要 3 条备选，换角度要 1 条，不要写理由', () => {
  assert.equal(verifyDone({ ...baseProject, verdict: 'doing', alternatives: ['a', 'b'] } as Project), false)
  assert.equal(verifyDone({ ...baseProject, verdict: 'doing', alternatives: ['a', 'b', 'c'] } as Project), true)
  assert.equal(verifyDone({ ...baseProject, verdict: 'pivot', alternatives: [] } as Project), false)
  assert.equal(verifyDone({ ...baseProject, verdict: 'pivot', alternatives: ['换个视角'] } as Project), true)
  assert.equal(verifyDone({ ...baseProject, verdict: 'not', verdictNote: '' } as Project), false)
  assert.equal(verifyDone({ ...baseProject, verdict: 'not', verdictNote: '题材已红海' } as Project), true)
  assert.equal(verifyDone({ ...baseProject, verdict: '' } as Project), false)
})

test('verifyChecks：信号、样本量、开篇、读者、结论都在清单里', () => {
  const items = verifyChecks({
    project: { ...baseProject, verdict: 'doing', alternatives: ['a', 'b', 'c'], opening: '系统激活' } as Project,
    signalCount: 1,
    sampleCount: SAMPLE_MIN,
    readerFilled: true,
  })
  const labels = items.map((i) => i.label)
  assert.ok(labels.some((l) => l.includes('信号')))
  assert.ok(labels.some((l) => l.includes('样本')))
  assert.ok(items.every((i) => i.ok))
})

test('verifyChecks：样本不足时该项不通过，不被当成已完成', () => {
  const items = verifyChecks({
    project: { ...baseProject, verdict: 'doing', alternatives: ['a', 'b', 'c'] } as Project,
    signalCount: 0,
    sampleCount: 2,
    readerFilled: true,
  })
  const sample = items.find((i) => i.label.includes('样本'))!
  const signal = items.find((i) => i.label.includes('信号'))!
  assert.equal(sample.ok, false)
  assert.equal(signal.ok, false)
})
