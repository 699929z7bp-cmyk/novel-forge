import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  useSaveStatus,
  saveLabel,
  markChapterSaved,
  markChapterSaving,
  markChapterError,
  clearChapter,
} from '../src/lib/saveStatus'

test('按章保存状态：两章互不覆盖，各自记住自己的保存时刻', () => {
  useSaveStatus.getState().reset()
  markChapterSaved(1, 1000)
  markChapterSaved(2, 2000)
  const s = useSaveStatus.getState().chapters
  assert.equal(s[1].at, 1000)
  assert.equal(s[2].at, 2000)
  assert.equal(s[1].phase, 'saved')
})

test('保存中/失败不抹掉上一次的保存时刻（只换相位）', () => {
  useSaveStatus.getState().reset()
  markChapterSaved(1, 1000)
  markChapterSaving(1)
  assert.deepEqual(useSaveStatus.getState().chapters[1], { phase: 'saving', at: 1000 })
  markChapterError(1)
  assert.deepEqual(useSaveStatus.getState().chapters[1], { phase: 'error', at: 1000 })
  markChapterSaved(1, 3000)
  assert.deepEqual(useSaveStatus.getState().chapters[1], { phase: 'saved', at: 3000 })
})

test('saveLabel 说人话：保存中 / 失败 / 已保存带时刻', () => {
  assert.equal(saveLabel(undefined).text, '')
  assert.equal(saveLabel({ phase: 'saving', at: 0 }).text, '保存中…')
  assert.equal(saveLabel({ phase: 'error', at: 0 }).tone, 'warn')
  const label = saveLabel({ phase: 'saved', at: new Date(2026, 0, 1, 9, 7).getTime() })
  assert.equal(label.text, '已保存 09:07')
  assert.equal(label.tone, 'ok')
})

test('clearChapter 只清指定章', () => {
  useSaveStatus.getState().reset()
  markChapterSaved(1, 1000)
  markChapterSaved(2, 2000)
  clearChapter(1)
  const s = useSaveStatus.getState().chapters
  assert.equal(1 in s, false)
  assert.equal(s[2].at, 2000)
})
