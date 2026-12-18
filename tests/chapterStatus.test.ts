import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { chapterStatus } from '../src/lib/chapterStatus'
import { makeChapter } from './support'

const full = { goal: '目标', conflict: '冲突', hookType: '悬念', pleasureType: '升级', characterIds: [1] }

test('空章：未起步、未完成，缺口是还没拆章', () => {
  const s = chapterStatus([])
  assert.equal(s.started, false)
  assert.equal(s.done, false)
  assert.equal(s.blocking, 0)
  assert.equal(s.val, '未拆章')
  assert.deepEqual(s.gaps.map((g) => g.key), ['no-chapter'])
})

test('空壳章：起步了，但目标、冲突、钩子、爽点都缺，不算完成', () => {
  const s = chapterStatus([makeChapter(1, { index: 1 })])
  assert.equal(s.started, true)
  assert.equal(s.done, false)
  assert.deepEqual(s.gaps.map((g) => g.key), ['goal', 'conflict', 'hook', 'pleasure', 'people'])
})

test('目标冲突齐全、钩子爽点达六成且无红警：完成', () => {
  const chs = [
    makeChapter(1, { index: 1, ...full }),
    makeChapter(1, { index: 2, ...full }),
    makeChapter(1, { index: 3, ...full }),
  ]
  const s = chapterStatus(chs)
  assert.equal(s.started, true)
  assert.equal(s.done, true)
  assert.equal(s.blocking, 0)
  assert.deepEqual(s.gaps, [])
  assert.equal(s.val, '3 章')
  assert.equal(s.goalDone, 3)
  assert.equal(s.conflictDone, 3)
  assert.equal(s.hookDone, 3)
  assert.equal(s.pleasureDone, 3)
})

test('有红报警：即使字段齐全，仍不算完成', () => {
  const chs = [makeChapter(1, { index: 1, ...full })]
  const s = chapterStatus(chs, 2)
  assert.equal(s.blocking, 2)
  assert.equal(s.done, false)
  assert.ok(s.gaps.some((g) => g.key === 'red'))
})

test('钩子覆盖不足六成：未完成', () => {
  const chs = [
    makeChapter(1, { index: 1, goal: 'g', conflict: 'c', hookType: '悬念', pleasureType: '升级' }),
    makeChapter(1, { index: 2, goal: 'g', conflict: 'c', pleasureType: '升级' }),
    makeChapter(1, { index: 3, goal: 'g', conflict: 'c', pleasureType: '升级' }),
  ]
  const s = chapterStatus(chs)
  assert.equal(s.done, false)
  assert.ok(s.gaps.some((g) => g.key === 'hook'))
})

test('六成门槛边界：五章三章有钩子正好达标，两章不足', () => {
  const mk = (hook: boolean) =>
    makeChapter(1, { index: 1, goal: 'g', conflict: 'c', hookType: hook ? '悬念' : '', pleasureType: '升级' })
  const three = chapterStatus([mk(true), mk(true), mk(true), mk(false), mk(false)])
  assert.equal(three.hookDone / three.count, 0.6)
  assert.equal(three.done, true)
  const two = chapterStatus([mk(true), mk(true), mk(false), mk(false), mk(false)])
  assert.equal(two.done, false)
})

test('人物覆盖单独统计，缺人物进缺口清单但不卡完成门禁', () => {
  const chs = [
    makeChapter(1, { index: 1, ...full, characterIds: [1, 2] }),
    makeChapter(1, { index: 2, ...full, characterIds: [] }),
  ]
  const s = chapterStatus(chs)
  assert.equal(s.peopleDone, 1)
  assert.equal(s.done, true)
  assert.ok(s.gaps.some((g) => g.key === 'people'))
})
