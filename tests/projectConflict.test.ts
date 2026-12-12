import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { changedProjectFields, conflictedProjectFields } from '../src/lib/projectConflict'
import type { Project } from '../src/db/types'

const base = {
  id: 1,
  gid: 'g1',
  title: '规则怪谈物业',
  genreGroup: '都市',
  subGenres: ['都市异能'],
  tags: ['规则怪谈'],
  topicLine: '',
  pitch: '甲版本',
  channel: '男频免费',
  targetWords: 100000,
  chapterWords: 2000,
  dailyWords: 6000,
  stockWords: 0,
  startDate: '2026-01-01',
  createdAt: 1,
  updatedAt: 10,
} as Project

test('项目冲突：只算内容字段，不算 updatedAt / id 这些同步元数据', () => {
  const next = { ...base, updatedAt: 99, id: 2, gid: 'g2' }
  assert.deepEqual(changedProjectFields(base, next), [])
})

test('项目冲突：字符串、数字、数组都按值判断', () => {
  assert.deepEqual(changedProjectFields(base, { ...base, pitch: '乙版本' }), ['pitch'])
  assert.deepEqual(changedProjectFields(base, { ...base, tags: ['规则怪谈', '群像'] }), ['tags'])
  assert.deepEqual(changedProjectFields(base, { ...base, targetWords: 120000 }), ['targetWords'])
  // 数组内容相同但引用不同，不算改
  assert.deepEqual(changedProjectFields(base, { ...base, subGenres: ['都市异能'] }), [])
})

test('项目冲突：两边改同一个字段才算撞车', () => {
  assert.deepEqual(conflictedProjectFields(['pitch'], ['pitch']), ['pitch'])
  assert.deepEqual(conflictedProjectFields(['tags'], ['pitch']), [])
  assert.deepEqual(conflictedProjectFields(['pitch', 'tags'], ['tags']), ['tags'])
})

test('项目冲突：大类与子类是一组，只改其中一个也会撞车', () => {
  assert.deepEqual(conflictedProjectFields(['genreGroup'], ['subGenres']), ['genreGroup', 'subGenres'])
  assert.deepEqual(conflictedProjectFields(['subGenres'], ['genreGroup']), ['genreGroup', 'subGenres'])
  // 只改子类、这边也只改子类：仍按同一组处理
  assert.deepEqual(conflictedProjectFields(['subGenres'], ['subGenres']), ['subGenres'])
})
test('项目冲突：卖点验收线跟着项目走，勾选变化也算内容改动', () => {
  assert.deepEqual(changedProjectFields(base, { ...base, pitchChecks: ['why'] }), ['pitchChecks'])
  assert.deepEqual(conflictedProjectFields(['pitchChecks'], ['pitchChecks']), ['pitchChecks'])
})