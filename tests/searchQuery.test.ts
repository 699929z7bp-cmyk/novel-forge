import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { highlightOf, matchClauses, parseQuery } from '../src/lib/searchQuery'

/** 批次六 #1：多词 / 排除 / 字段:值 的搜索条款 */

const FIELDS = [
  { key: 'name', label: '名称' },
  { key: 'type', label: '类型' },
  { key: 'definition', label: '定义' },
]

/** 造一条「整行文本 + 分字段文本」的取文函数 */
function getter(fields: Record<string, string>) {
  const all = Object.values(fields).join(' ').toLowerCase()
  return (key?: string) => (key ? (fields[key] ?? '').toLowerCase() : all)
}

test('单串还是单串：一个词就是一条 word 条款', () => {
  assert.deepEqual(parseQuery('青云'), [{ neg: false, kind: 'word', value: '青云' }])
})

test('空格 = AND，全角空格也认', () => {
  const c = parseQuery('青云　剑')
  assert.equal(c.length, 2)
  assert.ok(c.every((x) => x.kind === 'word' && !x.neg))
})

test('-词 是排除', () => {
  const c = parseQuery('青云 -剑')
  assert.deepEqual(c[1], { neg: true, kind: 'word', value: '剑' })
})

test('字段:值 认中文标签', () => {
  assert.deepEqual(parseQuery('类型:地名', FIELDS), [{ neg: false, kind: 'field', key: 'type', value: '地名' }])
})

test('字段:值 也认字段 key，全角冒号也认', () => {
  const c = parseQuery('definition：剑', FIELDS)
  assert.equal(c[0].kind, 'field')
  assert.equal(c[0].key, 'definition')
})

test('认不出的字段名不吞词：整串当普通词找', () => {
  assert.deepEqual(parseQuery('门派:青云', FIELDS), [{ neg: false, kind: 'word', value: '门派:青云' }])
})

test('单个 - 不算排除（作者可能真在找破折号）', () => {
  assert.deepEqual(parseQuery('-'), [{ neg: false, kind: 'word', value: '-' }])
})

test('空串与纯空白 = 零条款', () => {
  assert.deepEqual(parseQuery(''), [])
  assert.deepEqual(parseQuery('   '), [])
})

const row = { name: '青云剑宗', type: '门派', definition: '以剑入道的宗门' }

test('多词要同时命中', () => {
  const g = getter(row)
  assert.equal(matchClauses(g, parseQuery('青云 剑宗')), true)
  assert.equal(matchClauses(g, parseQuery('青云 刀')), false)
})

test('排除词命中即整条落选', () => {
  const g = getter(row)
  assert.equal(matchClauses(g, parseQuery('青云 -剑')), false)
  assert.equal(matchClauses(g, parseQuery('青云 -刀')), true)
})

test('字段条款只比那一个字段：定义里有「剑」但类型是门派', () => {
  const g = getter(row)
  assert.equal(matchClauses(g, parseQuery('类型:剑', FIELDS)), false)
  assert.equal(matchClauses(g, parseQuery('定义:剑', FIELDS)), true)
})

test('字段条款 + 排他一起用', () => {
  const g = getter(row)
  assert.equal(matchClauses(g, parseQuery('类型:门派 -定义:刀', FIELDS)), true)
  assert.equal(matchClauses(g, parseQuery('类型:门派 -定义:剑', FIELDS)), false)
})

test('大小写不敏感', () => {
  const g = getter({ name: 'Azure 之门' })
  assert.equal(matchClauses(g, parseQuery('azure')), true)
  assert.equal(matchClauses(g, parseQuery('AZURE')), true)
})

test('零条款 = 全通过（搜索框空着就是不过滤）', () => {
  assert.equal(matchClauses(getter(row), []), true)
})

test('高亮取最后一个正词（边打边收窄，最近输的那个才是要看的）', () => {
  assert.equal(highlightOf(parseQuery('青云 剑')), '剑')
})

test('只有排除词时不高亮', () => {
  assert.equal(highlightOf(parseQuery('-剑')), '')
})

test('字段条款也参与高亮（高亮它的值）', () => {
  assert.equal(highlightOf(parseQuery('类型:地名', FIELDS)), '地名')
})
test('空:字段 = 这一格还空着（P1-6）', () => {
  const g = getter({ name: '青云宗', type: '门派', definition: '', note: '待补' })
  const fields = [...FIELDS, { key: 'note', label: '备注' }]
  assert.deepEqual(parseQuery('空:定义', fields), [{ neg: false, kind: 'empty', key: 'definition', value: '' }])
  assert.equal(matchClauses(g, parseQuery('空:定义', fields)), true)
  assert.equal(matchClauses(getter({ ...row }), parseQuery('空:定义', fields)), false)
})
