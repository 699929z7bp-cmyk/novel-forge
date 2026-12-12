import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { countWords } from '../src/lib/rules'
import { wordsOf, wordsByProject, projectGroup, wordsInMonth, genreDistribution, milestones, nextMilestone } from '../src/lib/stats'

const DAY = 864e5
const NOW = 1_700_000_000_000

const rows = [
  { projectId: 1, index: 1, content: '风 起 于\r\n青萍之末' },
  { projectId: 1, index: 2, content: '' },
  { projectId: 2, index: 1, content: '先记账，再说话。' },
]

test('全书字数和逐章 countWords 累加一致（口径只有一处）', () => {
  const manual = rows.reduce((n, c) => n + countWords(c.content), 0)
  assert.equal(wordsOf(rows), manual)
  assert.equal(wordsOf([]), 0)
})

test('按项目分组的字数合计等于全书字数', () => {
  const byProject = wordsByProject(rows)
  assert.equal(byProject.get(1), countWords(rows[0].content) + countWords(rows[1].content))
  assert.equal(byProject.get(2), countWords(rows[2].content))
  assert.equal([...byProject.values()].reduce((a, b) => a + b, 0), wordsOf(rows))
})

test('项目分组：无正文归筹备', () => {
  assert.equal(projectGroup({ hasContent: false, lastWrite: 0, now: NOW }), 'prep')
})

test('项目分组：有正文且近几天动笔归在写', () => {
  assert.equal(projectGroup({ hasContent: true, lastWrite: NOW - 2 * DAY, now: NOW }), 'writing')
})

test('项目分组：有正文但超过阈值未动笔归搁置', () => {
  assert.equal(projectGroup({ hasContent: true, lastWrite: NOW - 20 * DAY, now: NOW }), 'stalled')
})

test('项目分组：选题判定不做直接搁置，即使近期有动作', () => {
  assert.equal(projectGroup({ hasContent: true, lastWrite: NOW - DAY, verdict: 'not', now: NOW }), 'stalled')
})

test('项目分组：换角度不算搁置，近期仍归在写', () => {
  assert.equal(projectGroup({ hasContent: true, lastWrite: NOW - DAY, verdict: 'pivot', now: NOW }), 'writing')
})

test('项目分组：人工标记完结归入完结组，哪怕久未动笔', () => {
  assert.equal(projectGroup({ hasContent: true, lastWrite: NOW - 60 * DAY, finished: true, now: NOW }), 'done')
})

test('项目分组：人工标记完结归入完结组，哪怕久未动笔', () => {
  assert.equal(projectGroup({ hasContent: true, lastWrite: NOW - 60 * DAY, finished: true, now: NOW }), 'done')
})

test('当月字数：只统计指定月份，跨月不计入', () => {
  const ops = [
    { date: '2026-12-08', words: 700 },
    { date: '2026-12-09', words: 500 },
    { date: '2026-11-30', words: 900 },
  ]
  assert.equal(wordsInMonth(ops, '2026-12'), 1200)
  assert.equal(wordsInMonth(ops, '2026-11'), 900)
})

test('题材分布：空题材归未选题，结果按数量降序', () => {
  const dist = genreDistribution([{ genreGroup: '玄幻' }, { genreGroup: '玄幻' }, { genreGroup: '' }, { genreGroup: '都市' }])
  assert.deepEqual(dist, [
    { label: '玄幻', count: 2 },
    { label: '未选题', count: 1 },
    { label: '都市', count: 1 },
  ])
})

test('里程碑：字数/章节/连更按档位判定达成与进度', () => {
  const list = milestones({ words: 12000, chapters: 10, targetWords: 600000, streak: 7 })
  const byKey = Object.fromEntries(list.map((m) => [m.key, m]))
  assert.equal(byKey['words-10000'].reached, true)
  assert.equal(byKey['words-50000'].reached, false)
  assert.equal(Number(byKey['words-50000'].progress.toFixed(4)), 0.24)
  assert.equal(byKey['chapters-10'].reached, true)
  assert.equal(byKey['chapters-50'].reached, false)
  assert.equal(byKey['streak-7'].reached, true)
  assert.equal(byKey['streak-30'].reached, false)
})

test('里程碑：完本档按目标字数判定，未设目标不出现', () => {
  const finishing = milestones({ words: 300000, chapters: 60, targetWords: 600000, streak: 12 })
  const finish = finishing.find((m) => m.kind === 'finish')!
  assert.equal(finish.reached, false)
  assert.equal(finish.progress, 0.5)
  const done = milestones({ words: 600000, chapters: 60, targetWords: 600000, streak: 12 })
  assert.equal(done.find((m) => m.kind === 'finish')!.reached, true)
  const noTarget = milestones({ words: 1000, chapters: 2, targetWords: 0, streak: 1 })
  assert.equal(noTarget.find((m) => m.kind === 'finish'), undefined)
})

test('下一个里程碑：取首个未达成；全部达成返回 null', () => {
  const list = milestones({ words: 12000, chapters: 10, targetWords: 600000, streak: 7 })
  assert.equal(nextMilestone(list)!.key, 'words-50000')
  const allDone = milestones({ words: 999999, chapters: 200, targetWords: 100, streak: 60 })
  assert.equal(nextMilestone(allDone), null)
})
