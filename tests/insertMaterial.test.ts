import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  insertAt,
  insertAtEnd,
  kindLabel,
  looksLikePrompt,
  materialBlock,
  materialParas,
  previewOf,
} from '../src/lib/insertMaterial'

const LIB = '【剧情结构 · 模板】\n他站在门口，没有进去。\n\n屋里有人说话，声音很轻。\n\n他退了一步。'

test('出处行被丢掉，正文段落留着', () => {
  assert.deepEqual(materialParas(LIB), ['他站在门口，没有进去。', '屋里有人说话，声音很轻。', '他退了一步。'])
})

test('空行不留，段内多空格压成一个', () => {
  assert.deepEqual(materialParas('第一段\n\n\n第二   段 \t 尾巴'), ['第一段', '第二 段 尾巴'])
})

test('段间单换行，不空行', () => {
  assert.equal(materialBlock(LIB), '他站在门口，没有进去。\n屋里有人说话，声音很轻。\n他退了一步。')
})

test('没有出处行的素材原样保全', () => {
  assert.deepEqual(materialParas('他只是笑了笑。\n然后走了。'), ['他只是笑了笑。', '然后走了。'])
})

test('空素材不产生空块', () => {
  assert.equal(materialBlock(''), '')
  assert.deepEqual(materialParas('   \n\n  '), [])
})

test('行首插入：不补前导换行', () => {
  const r = insertAt('原来的第一段。', 0, '新的一段。')
  assert.equal(r.text, '新的一段。\n原来的第一段。')
  assert.equal(r.caret, '新的一段。'.length)
})

test('行中插入：前后各补一个换行，光标落在块末', () => {
  const r = insertAt('上一段。下一段。', 4, '中间。')
  assert.equal(r.text, '上一段。\n中间。\n下一段。')
  assert.equal(r.text.slice(0, r.caret), '上一段。\n中间。')
})

test('文末插入：只补前导换行', () => {
  const r = insertAt('上一段。', 4, '最后。')
  assert.equal(r.text, '上一段。\n最后。')
  assert.equal(r.caret, r.text.length)
})

test('光标越界兜底到两端', () => {
  assert.equal(insertAt('abc', 99, 'x').text, 'abc\nx')
  assert.equal(insertAt('abc', -5, 'x').text, 'x\nabc')
})

test('章末插入：空章直接放，非空章接一行', () => {
  assert.equal(insertAtEnd('', '新的。').text, '新的。')
  assert.equal(insertAtEnd('上一段。\n\n', '新的。').text, '上一段。\n新的。')
  assert.equal(insertAtEnd('上一段。', '新的。').caret, '上一段。\n新的。'.length)
})

test('空块不动文本', () => {
  assert.equal(insertAt('abc', 1, '  ').text, 'abc')
  assert.equal(insertAt('abc', 1, '  ').caret, 1)
})

test('预览取第一段并截断', () => {
  assert.equal(previewOf(LIB), '他站在门口，没有进去。')
  assert.ok(previewOf('字'.repeat(80), 10).endsWith('…'))
})

test('带 {} 占位的骨架认成提示词', () => {
  const s = '按以下设定生成一段开篇：【小说类型】{填写小说类型} 【主角设定】{性别、身份}'
  assert.equal(looksLikePrompt(s), true)
  assert.equal(kindLabel(s), '提示词')
})

test('指令词能认出来（哪怕只有一个占位）', () => {
  assert.equal(looksLikePrompt('请扮演资深网文结构师，为一部小说生成完整大纲。'), true)
  assert.equal(looksLikePrompt('要求：前三章必须出现一次当众打脸。'), true)
})

test('真正的描写片段不算提示词', () => {
  const s = '他站在门口，没有进去。屋里有人说话，声音很轻，他退了一步。'
  assert.equal(looksLikePrompt(s), false)
  assert.equal(kindLabel(s), '片段')
})

test('单个占位符不算，避免误伤「他{笑}了一下」这种写法', () => {
  assert.equal(looksLikePrompt('他把刀{缓缓}抬起来，刀尖对着那人。'), false)
})
