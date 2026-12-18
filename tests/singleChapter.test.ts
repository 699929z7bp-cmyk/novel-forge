import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeBody, chapterPlainText, chapterMd } from '../src/lib/singleChapter'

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
