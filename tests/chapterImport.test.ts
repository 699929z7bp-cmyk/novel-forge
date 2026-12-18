import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { parseImportLines } from '../src/lib/chapterImport'
import type { CharacterRow } from '../src/db/types'

const characters: CharacterRow[] = [
  {
    id: 1,
    projectId: 1,
    createdAt: 0,
    updatedAt: 0,
    name: '陈默',
    aliases: ['老陈'],
    role: '',
    want: '',
    obstacle: '',
    relationCurve: '',
    firstChapter: null,
  },
  {
    id: 2,
    projectId: 1,
    createdAt: 0,
    updatedAt: 0,
    name: '林岚',
    aliases: [],
    role: '',
    want: '',
    obstacle: '',
    relationCurve: '',
    firstChapter: null,
  },
]

test('多分隔符容错：Tab / 半角| / 全角｜ / 丨 都能切列', () => {
  const rows = parseImportLines(
    ['A|目标|冲突|悬念|升级|陈默|2000', 'B｜目标｜冲突｜悬念｜升级｜老陈｜1800', 'C\t目标\t冲突\t悬念\t升级\t陈默\t1600', 'D丨目标丨冲突丨悬念丨升级丨陈默丨1500'].join('\n'),
    characters,
    3000,
  )
  assert.equal(rows.length, 4)
  assert.deepEqual(rows.map((r) => r.title), ['A', 'B', 'C', 'D'])
  assert.deepEqual(rows.map((r) => r.wordTarget), [2000, 1800, 1600, 1500])
})

test('人物按姓名与别名匹配，未匹配名进入 unmatchedNames 并标注', () => {
  const rows = parseImportLines('第一章|目标|冲突|悬念|升级|陈默,林岚,路人甲|2000', characters, 3000)
  const r = rows[0]
  assert.deepEqual(r.characterIds, [1, 2])
  assert.deepEqual(r.unmatchedNames, ['路人甲'])
  assert.ok(r.issues.some((i) => i.includes('路人甲')))
})

test('合法枚举保留，非法枚举置空并记入 issues，不静默丢弃', () => {
  const rows = parseImportLines('第一章|目标|冲突|飞来横祸|葵花宝典|陈默|2000', characters, 3000)
  const r = rows[0]
  assert.equal(r.hookType, '')
  assert.equal(r.pleasureType, '')
  assert.ok(r.issues.some((i) => i.includes('飞来横祸')))
  assert.ok(r.issues.some((i) => i.includes('葵花宝典')))

  const ok = parseImportLines('第二章|目标|冲突|危机|打脸|陈默|2000', characters, 3000)
  assert.equal(ok[0].hookType, '危机')
  assert.equal(ok[0].pleasureType, '打脸')
  assert.equal(ok[0].issues.length, 0)
})

test('兼容旧格式：没有人物列时，第 6 列数字作为目标字数', () => {
  const rows = parseImportLines('第一章|目标|冲突|悬念|升级|2000', characters, 3000)
  assert.equal(rows[0].wordTarget, 2000)
  assert.deepEqual(rows[0].characterIds, [])
})

test('空标题记入 issues；空行被过滤', () => {
  const rows = parseImportLines(['|目标|冲突|悬念|升级|陈默|2000', '', '   '].join('\n'), characters, 3000)
  assert.equal(rows.length, 1)
  assert.ok(rows[0].issues.some((i) => i.includes('标题为空')))
})

test('非法字数回兜底值', () => {
  const rows = parseImportLines('第一章|目标|冲突|悬念|升级|陈默|abc', characters, 3000)
  assert.equal(rows[0].wordTarget, 3000)
})

test('引号感知：双引号里的分隔符不切列，"" 还原成一个字面引号', () => {
  const rows = parseImportLines('第一章|"目标里|有竖线"|冲突|危机|打脸|陈默|2000', characters, 3000)
  const r = rows[0]
  assert.equal(r.goal, '目标里|有竖线')
  assert.equal(r.hookType, '危机')
  assert.equal(r.pleasureType, '打脸')
  assert.equal(r.wordTarget, 2000)

  const quoted = parseImportLines('第二章|"目标 ""引号"" 测试"|冲突|危机|打脸|陈默|2000', characters, 3000)[0]
  assert.equal(quoted.goal, '目标 "引号" 测试')
})

test('没加引号的超列并回冲突列并给出提示，不再静默串行', () => {
  const r = parseImportLines('第二章|目标|冲突|里|有竖线|危机|打脸|陈默|2000', characters, 3000)[0]
  assert.equal(r.conflict, '冲突 里 有竖线')
  assert.equal(r.hookType, '危机')
  assert.equal(r.pleasureType, '打脸')
  assert.equal(r.wordTarget, 2000)
  assert.ok(r.issues.some((i) => i.includes('列数超过 7')))
})
