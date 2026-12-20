import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeBody, chapterPlainText, chapterMd } from '../src/lib/singleChapter'
import { countWords, countWordsNoPunct } from '../src/lib/rules'

const FULL = '\u3000'

test('正文归一化：CRLF 统一、空行合并、行首尾去空格', () => {
  assert.equal(normalizeBody('  第一段  \r\n\r\n 第二段\n\n\n第三段  '), '第一段\n\n第二段\n\n第三段')
})

test('复制本章只要正文，不带章标题', () => {
  const text = chapterPlainText({ content: '甲\n乙' })
  assert.equal(text, '甲\n\n乙')
  assert.equal(text.includes('第'), false)
})

test('导出本章带二级章标题，标题为空也不留多余空格', () => {
  assert.equal(chapterMd({ index: 3, title: '雨夜', content: '正文' }), '## 第 3 章　雨夜\n\n正文\n')
  assert.equal(chapterMd({ index: 4, title: '', content: '正文' }), '## 第 4 章\n\n正文\n')
})

test('空章导出只留标题，不生成大片空行', () => {
  assert.equal(chapterMd({ index: 5, title: '', content: '  \n\n ' }), '## 第 5 章\n')
})

// ── 段首全角空格（7-5）：老实现 line.trim() 会把 U+3000 一起吃掉 ──

const INDENTED = `${FULL}${FULL}第一段。\n${FULL}${FULL}第二段。\n第三段。`

test('默认 strip：全角空格缩进被清掉（老行为不变）', () => {
  assert.equal(normalizeBody(INDENTED), '第一段。\n\n第二段。\n\n第三段。')
  assert.equal(normalizeBody(INDENTED, 'strip'), '第一段。\n\n第二段。\n\n第三段。')
})

test('keep：手打的全角空格原样保留', () => {
  assert.equal(normalizeBody(INDENTED, 'keep'), `${FULL}${FULL}第一段。\n\n${FULL}${FULL}第二段。\n\n第三段。`)
})

test('pad2：每段统一补两个全角空格，原本顶格的也补', () => {
  assert.equal(normalizeBody(INDENTED, 'pad2'), `${FULL}${FULL}第一段。\n\n${FULL}${FULL}第二段。\n\n${FULL}${FULL}第三段。`)
  // 已经有两个的不重复叠加
  assert.equal(normalizeBody(INDENTED, 'pad2'), normalizeBody(`${FULL}${FULL}${INDENTED}`, 'pad2'))
})

test('行尾空白与半角空格仍然清掉，段间空行仍然合并', () => {
  assert.equal(normalizeBody(`${FULL}x   \n\n\n  \n${FULL}y\t`, 'keep'), `${FULL}x\n\n${FULL}y`)
})

test('导出带字数口径：含标点 / 不含标点 都对得上', () => {
  const md = chapterMd({ index: 1, title: '雪夜', content: INDENTED }, { tally: true })
  const body = normalizeBody(INDENTED)
  assert.ok(md.endsWith(`---\n含标点 ${countWords(body).toLocaleString()} 字｜不含标点 ${countWordsNoPunct(body).toLocaleString()} 字\n`), md)
  // 口径真的是两个数，不是同一个数抄两遍
  assert.notEqual(countWords(body), countWordsNoPunct(body))
})

test('不带 tally 时导出结果和以前一字不差（不污染历史导出）', () => {
  assert.equal(chapterMd({ index: 3, title: '雨夜', content: '正文' }), '## 第 3 章　雨夜\n\n正文\n')
  assert.equal(chapterMd({ index: 6, title: '', content: '' }, { tally: true }), `## 第 6 章\n\n---\n含标点 0 字｜不含标点 0 字\n`)
})

test('缩进口径不影响字数（统计不吃缩进）', () => {
  assert.equal(countWords(normalizeBody(INDENTED, 'pad2')), countWords(normalizeBody(INDENTED)))
})
