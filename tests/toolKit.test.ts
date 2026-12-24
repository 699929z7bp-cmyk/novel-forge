import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fillPrompt, holeLabel, holesOf, isHole, missingOf } from '../src/lib/toolKit'

test('holeLabel 剥掉「填写」这个动词，其余原样', () => {
  assert.equal(holeLabel('填写小说类型'), '小说类型')
  assert.equal(holeLabel('  主角名  '), '主角名')
  assert.equal(holeLabel('性别、身份、核心处境'), '性别、身份、核心处境')
  assert.equal(holeLabel(''), '')
})

test('isHole 认中文短语，不认 JSON 片段 / 纯英文 / 数字开头', () => {
  assert.ok(isHole('主角名'))
  assert.ok(isHole('性别、身份、核心处境'), '顿号不是第一道要拦的 ASCII 标点')
  assert.ok(!isHole('"a":1'), '带引号冒号的是代码')
  assert.ok(!isHole('abc'), '没有汉字')
  assert.ok(!isHole('3个'))
  assert.ok(!isHole('   '))
  assert.ok(!isHole(''))
})

test('holesOf 去重且保序：顺序等于正文里第一次出现的顺序', () => {
  const c = '书名《{书名}》，类型：{填写小说类型}，主角叫{主角名}。开篇要让{主角名}先吃亏。'
  assert.deepEqual(holesOf(c), ['书名', '小说类型', '主角名'])
})

test('holesOf 同一个空重复 3 次只算 1 个（表单不能出现 3 个同名输入框）', () => {
  assert.deepEqual(holesOf('{主角名}抬头，{主角名}没说话，{主角名}走了。'), ['主角名'])
})

test('holesOf 不吃 JSON 片段与超长花括号（正文里的括号不是空）', () => {
  const long = '超长花括号内容'.repeat(4) // 28 字，超过 24 字上限
  assert.ok(long.length > 24)
  assert.deepEqual(holesOf(`《退婚》{"a":1} 里 {${long}} 的空`), [])
})

test('holesOf 不吃换行里的花括号（跨行不是占位）', () => {
  assert.deepEqual(holesOf('第一行 {上半\n下半} 第二行'), [])
})

test('holesOf 空模板安全返回空数组', () => {
  assert.deepEqual(holesOf(''), [])
  assert.deepEqual(holesOf(undefined as unknown as string), [])
})

test('fillPrompt 原位替换，正文其余一字不动', () => {
  const c = '书名《{书名}》，类型：{填写小说类型}。'
  const out = fillPrompt(c, { 书名: '退婚以后我成了首富', 小说类型: '都市逆袭' })
  assert.equal(out, '书名《退婚以后我成了首富》，类型：都市逆袭。')
  assert.ok(!out.includes('{'), '填完不该再留占位')
})

test('fillPrompt 同一个空出现多次，全部替换', () => {
  const out = fillPrompt('{主角名}抬头，{主角名}没说话。', { 主角名: '陈默' })
  assert.equal(out, '陈默抬头，陈默没说话。')
})

test('fillPrompt 没填的空保留原占位，不换成空串', () => {
  const out = fillPrompt('书名《{书名}》，主角{主角名}。', { 书名: '长夜' })
  assert.equal(out, '书名《长夜》，主角{主角名}。')
})

test('fillPrompt 只有空白的值算没填', () => {
  assert.equal(fillPrompt('《{书名}》', { 书名: '   ' }), '《{书名}》')
})

test('fillPrompt 值里带 $ 和反斜杠不被当替换语法（不是 String.replace 的 $1 陷阱）', () => {
  const out = fillPrompt('《{书名}》', { 书名: '$1\\d 测试' })
  assert.equal(out, '《$1\\d 测试》')
})

test('fillPrompt 不碰 JSON 片段，哪怕 values 里正好有同名键', () => {
  assert.equal(fillPrompt('{"a":1} 与 {主角名}', { '主角名': '陈默', '"a":1': 'X' }), '{"a":1} 与 陈默')
})

test('missingOf 只报真没填的，且顺序跟孔位一致', () => {
  assert.deepEqual(missingOf('{甲}{乙}{丙}', { 甲: '1', 丙: '3' }), ['乙'])
  assert.deepEqual(missingOf('{甲}{乙}', {}), ['甲', '乙'])
  assert.deepEqual(missingOf('{甲}{乙}', { 甲: '1', 乙: '2' }), [])
})
