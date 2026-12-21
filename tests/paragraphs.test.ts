import test from 'node:test'
import assert from 'node:assert/strict'
import { anchorOf, offsetOf, paragraphAt, paragraphCount, splitParagraphs } from '../src/lib/paragraphs'

const text = '第一段第一句。\n第一段第二句。\n\n第二段。\n\n\n第三段。'

test('paragraphs: 空行分段，单换行留在段内', () => {
  const ps = splitParagraphs(text)
  assert.equal(ps.length, 3)
  assert.equal(ps[0].text, '第一段第一句。\n第一段第二句。')
  assert.equal(ps[1].text, '第二段。')
  assert.equal(ps[2].text, '第三段。')
  assert.equal(paragraphCount(text), 3)
})

test('paragraphs: 段内偏移能算回绝对位置（批注锚点用）', () => {
  const ps = splitParagraphs(text)
  const at = text.indexOf('第二段')
  const a = anchorOf(ps, at)
  assert.deepEqual(a, { p: 1, d: 0 })
  assert.equal(offsetOf(ps, a), at)
})

test('paragraphs: 段落变短时锚点夹到段尾，不会指到下一段去', () => {
  const ps = splitParagraphs('短。\n\n第二段。')
  assert.equal(offsetOf(ps, { p: 0, d: 99 }), 2, '第一段只有 2 个字')
})

test('paragraphs: 越界与空文本都不崩', () => {
  const ps = splitParagraphs('')
  assert.equal(ps.length, 0)
  assert.equal(paragraphAt(ps, 10), null)
  const one = splitParagraphs('只有一段')
  assert.equal(paragraphAt(one, 999)!.index, 0)
  assert.equal(paragraphAt(one, -5)!.index, 0)
})
