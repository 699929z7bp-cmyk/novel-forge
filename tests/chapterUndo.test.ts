import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  pushUndo,
  popUndo,
  UNDO_MAX,
  loadUndoStack,
  saveUndoStack,
  clearUndoStack,
  type UndoEntry,
  type UndoStep,
} from '../src/lib/chapterUndo'

const entry = (label: string, steps: UndoStep[] = [{ op: 'delete', ids: [1] }]): UndoEntry => ({
  label,
  steps,
})

test('pushUndo 入栈并裁剪到上限（丢弃最早的）', () => {
  let stack: UndoEntry[] = []
  for (let i = 0; i < UNDO_MAX + 5; i++) stack = pushUndo(stack, entry(`e${i}`))
  assert.equal(stack.length, UNDO_MAX)
  assert.equal(stack[0].label, 'e5')
  assert.equal(stack[UNDO_MAX - 1].label, `e${UNDO_MAX + 4}`)
})

test('popUndo 弹出栈顶；空栈返回 null', () => {
  let stack = pushUndo(pushUndo([], entry('a')), entry('b'))
  const p1 = popUndo(stack)
  assert.equal(p1!.entry.label, 'b')
  stack = p1!.rest
  const p2 = popUndo(stack)
  assert.equal(p2!.entry.label, 'a')
  assert.equal(popUndo(p2!.rest), null)
})

test('save/load 跨刷新往返：命令结构无损', () => {
  const pid = 900001
  clearUndoStack(pid)
  const stack = pushUndo(
    pushUndo([], entry('克隆第 5 章', [
      { op: 'delete', ids: [42] },
      { op: 'reorder', ordered: [3, 1, 2] },
    ])),
    entry('批量改', [{
      op: 'restore',
      rows: [{
        id: 7,
        patch: { hookType: '悬念', pleasureType: '', status: 'done', wordTarget: 3000 },
      }],
    }]),
  )
  saveUndoStack(pid, stack)
  const loaded = loadUndoStack(pid)
  assert.deepEqual(loaded, stack)
  clearUndoStack(pid)
  assert.equal(loadUndoStack(pid).length, 0)
})

test('按项目隔离：A 项目的栈不会串到 B', () => {
  const a = 900002
  const b = 900003
  clearUndoStack(a)
  clearUndoStack(b)
  saveUndoStack(a, [entry('A 的操作')])
  assert.equal(loadUndoStack(a).length, 1)
  assert.equal(loadUndoStack(b).length, 0)
  clearUndoStack(a)
  clearUndoStack(b)
})

test('坏库 / 旧版本 / 畸形命令一律读成空栈或丢弃坏条目', () => {
  const pid = 900004
  localStorage.setItem(`nf:chapter-undo:${pid}`, '{not json')
  assert.deepEqual(loadUndoStack(pid), [])

  localStorage.setItem(`nf:chapter-undo:${pid}`, JSON.stringify({ v: 1, stack: [entry('v1')] }))
  assert.deepEqual(loadUndoStack(pid), [])

  // 一条合法 + 一条畸形：合法保留，畸形丢弃
  localStorage.setItem(`nf:chapter-undo:${pid}`, JSON.stringify({
    v: 2,
    stack: [
      entry('好的', [{ op: 'delete', ids: [1, 2] }]),
      entry('坏的', [{ op: 'delete', ids: ['oops'] }]),
      { label: '无 steps' },
    ],
  }))
  const loaded = loadUndoStack(pid)
  assert.equal(loaded.length, 1)
  assert.equal(loaded[0].label, '好的')
  clearUndoStack(pid)
})

test('restore 带操作前时间戳：合法值往返保留，脏值忽略', () => {
  const pid = 900006
  localStorage.setItem(`nf:chapter-undo:${pid}`, JSON.stringify({
    v: 2,
    stack: [{
      label: '批量改',
      steps: [{
        op: 'restore',
        rows: [{
          id: 1,
          patch: { hookType: '悬念', pleasureType: '', status: 'done', wordTarget: 3000 },
          beforeUpdatedAt: 12345,
        }],
      }],
    }],
  }))
  const loaded = loadUndoStack(pid)
  const step = loaded[0]?.steps[0]
  assert.equal(step?.op, 'restore')
  if (step?.op === 'restore') assert.equal(step.rows[0].beforeUpdatedAt, 12345)
  clearUndoStack(pid)
})

test('restoreBackup（覆盖导入的逆操作）可序列化往返；坏行整条丢弃', () => {
  const pid = 900007
  const good = {
    op: 'restoreBackup',
    rows: [{
      id: 3, projectId: pid, index: 3, title: '旧章', goal: '', conflict: '', hookType: '',
      pleasureType: '', characterIds: [], tags: [], sideLine: '', viewpoint: '', wordTarget: 2000,
      content: '', status: 'draft', storyDay: null, createdAt: 1, updatedAt: 2,
    }],
    deleteIds: [9, 10],
    trashIds: [11],
  }
  localStorage.setItem(`nf:chapter-undo:${pid}`, JSON.stringify({ v: 2, stack: [{ label: '覆盖导入', steps: [good] }] }))
  const loaded = loadUndoStack(pid)
  assert.equal(loaded.length, 1)
  const step = loaded[0].steps[0]
  assert.equal(step?.op, 'restoreBackup')
  if (step?.op === 'restoreBackup') {
    assert.deepEqual(step.deleteIds, [9, 10])
    assert.equal(step.rows[0].title, '旧章')
  }

  localStorage.setItem(`nf:chapter-undo:${pid}`, JSON.stringify({
    v: 2,
    stack: [{ label: '坏行', steps: [{ ...good, rows: [{ id: 'oops', index: 1 }] }] }],
  }))
  assert.deepEqual(loadUndoStack(pid), [])
  clearUndoStack(pid)
})

test('restore 命令校验字段类型：status 非法整条丢弃', () => {
  const pid = 900005
  localStorage.setItem(`nf:chapter-undo:${pid}`, JSON.stringify({
    v: 2,
    stack: [{
      label: '坏状态',
      steps: [{ op: 'restore', rows: [{ id: 1, patch: { hookType: '', pleasureType: '', status: 'weird', wordTarget: 1 } }] }],
    }],
  }))
  assert.deepEqual(loadUndoStack(pid), [])
  clearUndoStack(pid)
})
