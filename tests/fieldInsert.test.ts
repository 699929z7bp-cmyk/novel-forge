import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appendBlock, insertIntoField } from '../src/lib/fieldInsert'

test('appendBlock 空字段直接放素材', () => {
  assert.equal(appendBlock('', '地理：三面环山'), '地理：三面环山')
  assert.equal(appendBlock('   \n\n ', '地理：三面环山'), '地理：三面环山')
})

test('appendBlock 已有内容用空行隔开，不覆盖不粘成一坨', () => {
  assert.equal(appendBlock('气候湿冷。', '山多，平原少。'), '气候湿冷。\n\n山多，平原少。')
})

test('appendBlock 已有内容尾部有一堆空行也先收干净', () => {
  assert.equal(appendBlock('气候湿冷。\n\n  \n', '山多，平原少。'), '气候湿冷。\n\n山多，平原少。')
})

test('appendBlock 素材是空的：原样返回，不凭空多出空行', () => {
  assert.equal(appendBlock('气候湿冷。', '   '), '气候湿冷。')
  assert.equal(appendBlock('', ''), '')
})

/** 最小 mock：只给 insertIntoField 真正会碰的几个成员 */
function fakeField(tagName: string, value: string, type = 'text') {
  const log: string[] = []
  const el = {
    tagName,
    type,
    value,
    focus: () => log.push('focus'),
    setSelectionRange: (a: number, b: number) => log.push(`caret:${a}:${b}`),
    dispatchEvent: () => log.push('input'),
  }
  return { el, log }
}

test('insertIntoField 追加到 textarea 末尾，并且触发一次 input（React 靠它收 onChange）', () => {
  const { el, log } = fakeField('TEXTAREA', '气候湿冷。')
  const ok = insertIntoField(el as unknown as Element, '山多，平原少。')
  assert.equal(ok, true)
  assert.equal(el.value, '气候湿冷。\n\n山多，平原少。')
  assert.deepEqual(log, ['input', 'focus', `caret:${el.value.length}:${el.value.length}`])
})

test('insertIntoField 空 textarea 直接写，开头不留空行', () => {
  const { el } = fakeField('TEXTAREA', '')
  insertIntoField(el as unknown as Element, '地理：三面环山')
  assert.equal(el.value, '地理：三面环山')
})

test('insertIntoField 拒绝非文本目标：null / div / 数字框 / 下拉', () => {
  assert.equal(insertIntoField(null, 'x'), false)
  const div = fakeField('DIV', '')
  assert.equal(insertIntoField(div.el as unknown as Element, 'x'), false)
  assert.equal(div.el.value, '', '被拒绝时不该动到原来的值')
  const num = fakeField('INPUT', '3', 'number')
  assert.equal(insertIntoField(num.el as unknown as Element, 'x'), false)
  assert.equal(num.el.value, '3')
  const sel = fakeField('SELECT', '')
  assert.equal(insertIntoField(sel.el as unknown as Element, 'x'), false)
})

test('insertIntoField 短文本字段也能插（input type=text）', () => {
  const { el } = fakeField('INPUT', '青云宗')
  const ok = insertIntoField(el as unknown as Element, '（后改名：青云剑派）')
  assert.equal(ok, true)
  assert.equal(el.value, '青云宗\n\n（后改名：青云剑派）')
})
