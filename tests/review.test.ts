import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { AnnotationRow } from '../src/db/types'
import { annotationState, authorLabel, canReview, isOpen, reviewQueue } from '../src/lib/review'

const ann = (i: number, chapterNo: number, status?: 'open' | 'resolved', author?: string, role?: AnnotationRow['role']): AnnotationRow => ({
  id: i,
  projectId: 1,
  chapterNo,
  start: i * 10,
  end: i * 10 + 5,
  anchor: '原文',
  body: '意见',
  author,
  role,
  status,
  createdAt: i,
  updatedAt: i,
})

test('旧批注没有 status 时按未处理算', () => {
  assert.equal(annotationState({}), 'open')
  assert.equal(isOpen({}), true)
  assert.equal(annotationState({ status: 'resolved' }), 'resolved')
})

test('评审台只留未处理，并按章号、位置排序', () => {
  const rows = [ann(3, 4, 'open'), ann(2, 2, 'resolved'), ann(1, 2, 'open')]
  assert.deepEqual(reviewQueue(rows).map((x) => x.id), [1, 3])
})

test('作者标签：旧数据回落到本机，有角色时带角色', () => {
  assert.equal(authorLabel({}), '本机')
  assert.equal(authorLabel({ author: '责编小周', role: '编辑' }), '责编小周 · 编辑')
})

test('权限：作者 / 编辑能评审，运营 / 只读不能', () => {
  assert.equal(canReview('作者'), true)
  assert.equal(canReview('编辑'), true)
  assert.equal(canReview('运营'), false)
  assert.equal(canReview('只读'), false)
})
