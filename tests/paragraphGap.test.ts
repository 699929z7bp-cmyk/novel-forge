import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeBody, chapterPlainText, chapterMd } from '../src/lib/singleChapter'

const FULL = '\u3000'
const SRC = '第一段。\n第二段。\n第三段。'

// ── 段落间隔口径（第 9 批 9-3）：三档都是真实存在的投稿格式 ──

test('9-3 默认 blank：段间空一行，和老行为逐字一致', () => {
  assert.equal(normalizeBody(SRC), '第一段。\n\n第二段。\n\n第三段。')
  assert.equal(normalizeBody(SRC, 'strip', 'blank'), '第一段。\n\n第二段。\n\n第三段。')
})

test('9-3 flat：段间只换行、不空行', () => {
  assert.equal(normalizeBody(SRC, 'strip', 'flat'), SRC)
})

test('9-3 indent：段间不空行，每段补两个全角空格', () => {
  assert.equal(
    normalizeBody(SRC, 'strip', 'indent'),
    `${FULL}${FULL}第一段。\n${FULL}${FULL}第二段。\n${FULL}${FULL}第三段。`,
  )
})

test('9-3 indent 不叠加：pad2 已经补过两格，不会变成四格', () => {
  const once = normalizeBody(SRC, 'pad2', 'indent')
  const twice = normalizeBody(once, 'pad2', 'indent')
  assert.equal((once.match(/\u3000/g) ?? []).length, 6)
  assert.equal((twice.match(/\u3000/g) ?? []).length, 6)
})

test('9-3 indent + keep：手打缩进只保留一份，不变成四格', () => {
  const src = `${FULL}${FULL}第一段。\n${FULL}第二段。`
  assert.equal(normalizeBody(src, 'keep', 'indent'), `${FULL}${FULL}第一段。\n${FULL}${FULL}第二段。`)
})

test('9-3 空格子 / 多余空行在三档里都被吃掉，不出现连续空行', () => {
  const messy = '  \n第一段。\n\n\n  \n第二段。\n  '
  for (const gap of ['blank', 'flat', 'indent'] as const) {
    const out = normalizeBody(messy, 'strip', gap)
    assert.equal(out.includes('\n\n\n'), false, `${gap} 出现三连换行`)
    assert.equal(out.startsWith('\n'), false, `${gap} 开头留了空行`)
  }
})

test('9-3 复制与导出都吃这一档，标题与字数口径不受影响', () => {
  assert.equal(chapterPlainText({ content: SRC }, { gap: 'flat' }), SRC)
  const md = chapterMd({ index: 7, title: '雨', content: SRC }, { gap: 'flat', tally: true })
  assert.equal(md.startsWith('## 第 7 章　雨\n\n'), true)
  assert.equal(md.includes('第一段。\n第二段。'), true)
  assert.equal(md.includes('含标点'), true)
})
