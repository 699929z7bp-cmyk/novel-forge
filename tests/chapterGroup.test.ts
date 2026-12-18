import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { ChapterRow, VolumeRow } from '../src/db/types'
import { groupChapters, fieldOptions, readGroupMode, saveGroupMode } from '../src/lib/chapterGroup'

function ch(id: number, index: number, sideLine = '', viewpoint = ''): ChapterRow {
  return {
    id,
    index,
    title: '',
    goal: '',
    conflict: '',
    hookType: '',
    pleasureType: '',
    characterIds: [],
    wordTarget: 0,
    content: '',
    status: 'draft',
    sideLine,
    viewpoint,
  }
}

const emptyVolumes: VolumeRow[] = []

test('按支线分组：有值归组，空白进未标注组，组序按最前章号', () => {
  const chapters = [
    ch(1, 1, '复仇线'),
    ch(2, 2, '成长线'),
    ch(3, 3, ''),
    ch(4, 4, '复仇线'),
  ]
  const groups = groupChapters(chapters, emptyVolumes, 'sideLine')
  assert.deepEqual(groups.map((g) => g.label), ['复仇线', '成长线', '未标注支线'])
  assert.deepEqual(groups[0].chapters.map((c) => c.index), [1, 4])
  assert.deepEqual(groups[1].chapters.map((c) => c.index), [2])
  assert.deepEqual(groups[2].chapters.map((c) => c.index), [3])
})

test('按视角分组：空白进未标注视角组', () => {
  const chapters = [ch(1, 1, '', '沈砚视角'), ch(2, 2, '', ''), ch(3, 3, '', '沈砚视角')]
  const groups = groupChapters(chapters, emptyVolumes, 'viewpoint')
  assert.deepEqual(groups.map((g) => g.label), ['沈砚视角', '未标注视角'])
  assert.deepEqual(groups[0].chapters.map((c) => c.index), [1, 3])
  assert.deepEqual(groups[1].chapters.map((c) => c.index), [2])
})

test('按卷分组：无卷时归未分卷组，不带 volume', () => {
  const chapters = [ch(1, 1), ch(2, 2)]
  const groups = groupChapters(chapters, emptyVolumes, 'volume')
  assert.equal(groups.length, 1)
  assert.equal(groups[0].label, '未分卷')
  assert.equal(groups[0].volume, undefined)
  assert.equal(groups[0].chapters.length, 2)
})

test('fieldOptions：去重、去空白、按中文排序', () => {
  const chapters = [ch(1, 1, '复仇线'), ch(2, 2, '成长线'), ch(3, 3, ''), ch(4, 4, '复仇线')]
  assert.deepEqual(fieldOptions(chapters, 'sideLine'), ['复仇线', '成长线'].sort((a, b) => a.localeCompare(b, 'zh-CN')))
  assert.deepEqual(fieldOptions(chapters, 'viewpoint'), [])
})

test('分组模式记忆：未存回按卷；合法值回读；非法回按卷', () => {
  localStorage.clear()
  assert.equal(readGroupMode(), 'volume')
  saveGroupMode('sideLine')
  assert.equal(readGroupMode(), 'sideLine')
  saveGroupMode('viewpoint')
  assert.equal(readGroupMode(), 'viewpoint')
  localStorage.setItem('nf:chapter-group', 'bogus')
  assert.equal(readGroupMode(), 'volume')
})
