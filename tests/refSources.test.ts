import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  REF_ORDER,
  REF_SOURCES,
  refHref,
  refLabel,
  refSourceOf,
  refWordsOf,
} from '../src/lib/refSources'
import { patternsFrom } from '../src/lib/settingIndex'
import { fieldsOf } from '../src/lib/settingFields'
import { charFields } from '../src/lib/charFields'

/** 第 10 批 #13：引用索引的来源注册表 */

test('注册表：5 个来源，表名 / 顺序唯一，标签非空', () => {
  assert.equal(REF_SOURCES.length, 5)
  const tables = REF_SOURCES.map((s) => s.table)
  assert.equal(new Set(tables).size, 5)
  const orders = REF_SOURCES.map((s) => s.order)
  assert.equal(new Set(orders).size, 5)
  for (const s of REF_SOURCES) {
    assert.ok(s.label.trim().length > 0, `${s.table} 没有标签`)
    assert.ok(s.nameKey.trim().length > 0, `${s.table} 没有正名字段`)
  }
})

test('展示顺序：人物 / 势力 / 金手指 / 名词 / 数值', () => {
  assert.deepEqual([...REF_ORDER], ['characters', 'factions', 'goldenFingers', 'terms', 'numericFacts'])
})

test('refLabel / refSourceOf：认表也认未知表', () => {
  assert.equal(refLabel('terms'), '名词')
  assert.equal(refLabel('characters'), '人物')
  assert.equal(refLabel('nonexistent'), 'nonexistent')
  assert.equal(refSourceOf('numericFacts')?.label, '数值')
  assert.equal(refSourceOf('nonexistent'), undefined)
})

test('名字与别名字段必须真的在那一栏的字段表里（和 #12 的 schema 对齐）', () => {
  for (const s of REF_SOURCES) {
    // 人物不在设定页，字段表来自 charFields
    const fields = s.tab ? fieldsOf(s.tab) : charFields
    const keys = fields.map((f) => f.key)
    assert.ok(keys.includes(s.nameKey), `${s.table} 的正名字段 ${s.nameKey} 不在字段表里`)
    for (const k of s.aliasKeys) {
      assert.ok(keys.includes(k), `${s.table} 的别名字段 ${k} 不在字段表里`)
    }
  }
})

test('只有名词与人物认别名：金手指、数值表、势力只认正名', () => {
  const withAlias = REF_SOURCES.filter((s) => s.aliasKeys.length).map((s) => s.table)
  assert.deepEqual(withAlias.sort(), ['characters', 'terms'])
})

test('refHref：人物去人物页，其余去设定页那一栏', () => {
  assert.equal(refHref('characters', 7), '/characters?id=7')
  const term = refHref('terms', 7)
  assert.ok(term.startsWith('/setting?tab=') && term.endsWith('&id=7'), term)
  assert.equal(decodeURIComponent(term), '/setting?tab=名词表&id=7')
  assert.equal(decodeURIComponent(refHref('numericFacts', 3)), '/setting?tab=数值表&id=3')
  // 表名不认识时给一个能落地的地址，而不是 404 式空串
  assert.equal(refHref('unknown', 1), '/setting')
})

test('refWordsOf：数组别名、字符串别名、缺字段都收得住', () => {
  const terms = refSourceOf('terms')!
  assert.deepEqual(refWordsOf(terms, { name: '李剑', aliases: ['剑哥', '  '] }), {
    name: '李剑',
    aliases: ['剑哥', '  '],
  })
  const chars = refSourceOf('characters')!
  assert.deepEqual(refWordsOf(chars, { name: '林川' }), { name: '林川', aliases: [] })
  // 字符串形态也认（旧数据 / 导入的 tags 被存成逗号串时）
  assert.deepEqual(refWordsOf(terms, { name: '破钟', aliases: '旧钟' }), { name: '破钟', aliases: ['旧钟'] })
})

test('patternsFrom：只按注册表的 aliasKeys 取别名 —— 数值的 unitAliases 不进词表', () => {
  const pats = patternsFrom({
    numericFacts: [{ id: 5, name: '七栋', unitAliases: ['幢'] }],
    goldenFingers: [{ id: 2, name: '夜班表', aliases: ['排班表'] }],
    terms: [{ id: 1, name: '李剑', aliases: ['阿剑'] }],
  })
  const byKey = new Map(pats.map((p) => [p.key, p]))
  assert.deepEqual(byKey.get('numericFacts:5')?.words, ['七栋'])
  assert.deepEqual(byKey.get('goldenFingers:2')?.words, ['夜班表'])
  assert.deepEqual(byKey.get('terms:1')?.words, ['李剑', '阿剑'])
})

test('patternsFrom：短词被长词整段盖住时只留长的（一次出现别算两次）', () => {
  const pats = patternsFrom({ terms: [{ id: 1, name: '青云宗', aliases: ['青云'] }] })
  assert.deepEqual(pats[0].words, ['青云宗'])
})

test('patternsFrom：来源表里没有的 key 不会凭空长出条目', () => {
  const pats = patternsFrom({ terms: [{ id: 1, name: '甲' }] })
  assert.deepEqual(pats.map((p) => p.table), ['terms'])
})
