import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { VOLUME_WORDS } from '../src/lib/volumes'
import { readWritingPref, saveWritingPref, resetWritingPref, WRITING_PREF_KEYS } from '../src/lib/writingPref'

test('未存偏好时回退内置常量', () => {
  localStorage.clear()
  const p = readWritingPref()
  assert.equal(p.chapterWords, VOLUME_WORDS.fallbackChapterWords)
  assert.equal(p.targetWords, VOLUME_WORDS.fallbackTargetWords)
  assert.equal(p.volMin, VOLUME_WORDS.lintMin)
  assert.equal(p.volMax, VOLUME_WORDS.lintMax)
})

test('保存正数后读回覆写值', () => {
  localStorage.clear()
  saveWritingPref({ chapterWords: 2500, targetWords: 800000, volMin: 100000, volMax: 350000 })
  const p = readWritingPref()
  assert.equal(p.chapterWords, 2500)
  assert.equal(p.targetWords, 800000)
  assert.equal(p.volMin, 100000)
  assert.equal(p.volMax, 350000)
})

test('非法 / 非正数不落库，回退默认', () => {
  localStorage.clear()
  saveWritingPref({ chapterWords: 0, targetWords: -1, volMin: NaN, volMax: 0 })
  assert.equal(localStorage.getItem(WRITING_PREF_KEYS.chapterWords), null)
  assert.equal(localStorage.getItem(WRITING_PREF_KEYS.targetWords), null)
  assert.equal(localStorage.getItem(WRITING_PREF_KEYS.volMin), null)
  assert.equal(localStorage.getItem(WRITING_PREF_KEYS.volMax), null)
  const p = readWritingPref()
  assert.equal(p.chapterWords, VOLUME_WORDS.fallbackChapterWords)
  assert.equal(p.targetWords, VOLUME_WORDS.fallbackTargetWords)
})

test('薄底 ≥ 厚顶视为填反，整体回默认', () => {
  localStorage.clear()
  saveWritingPref({ volMin: 400000, volMax: 80000 })
  const p = readWritingPref()
  assert.equal(p.volMin, VOLUME_WORDS.lintMin)
  assert.equal(p.volMax, VOLUME_WORDS.lintMax)
})

test('恢复默认清空四个键', () => {
  localStorage.clear()
  saveWritingPref({ chapterWords: 2500, targetWords: 800000, volMin: 100000, volMax: 350000 })
  resetWritingPref()
  assert.equal(localStorage.getItem(WRITING_PREF_KEYS.chapterWords), null)
  assert.equal(localStorage.getItem(WRITING_PREF_KEYS.targetWords), null)
  assert.equal(localStorage.getItem(WRITING_PREF_KEYS.volMin), null)
  assert.equal(localStorage.getItem(WRITING_PREF_KEYS.volMax), null)
})
