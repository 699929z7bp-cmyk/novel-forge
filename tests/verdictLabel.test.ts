/**
 * 决定的三种写法（0.9.9）：全站只此一份，认不出的旧值不许冒充任何一档。
 *
 * 这条测试盯的是一个真实事故：项目库原先用「不是 doing、不是 pivot 就当不做」的三段式，
 * 于是更早版本写进库里的 `go`（当时的意思是「决定做」）被显示成「历史决定：不做」——
 * 正好说反，而且不会报错，只有老书的作者自己看得出来。
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { VERDICTS, isVerdict, verdictLabel, verdictPastLabel } from '../src/lib/options'

test('verdictLabel：三档都是人话，且不带「历史决定」前缀', () => {
  assert.equal(verdictLabel('doing'), '决定做')
  assert.equal(verdictLabel('pivot'), '换角度')
  assert.equal(verdictLabel('not'), '不做')
})

test('verdictLabel：旧口径值一律「旧记录」，不许当成不做', () => {
  for (const legacy of ['go', 'drop', 'GO', 'yes', 'no', '1']) {
    assert.equal(verdictLabel(legacy), '旧记录', `旧值 ${legacy} 被写成了别的意思`)
    assert.notEqual(verdictLabel(legacy), '不做', `旧值 ${legacy} 被当成「不做」`)
  }
})

test('verdictLabel：空值返回空串（调用方 filter 掉，不留半句话）', () => {
  assert.equal(verdictLabel(''), '')
  assert.equal(verdictLabel(undefined), '')
  assert.equal(verdictLabel(null), '')
})

test('verdictPastLabel：过去时，与项目库同一套判定', () => {
  assert.equal(verdictPastLabel('doing'), '曾决定做')
  assert.equal(verdictPastLabel('pivot'), '曾换角度')
  assert.equal(verdictPastLabel('not'), '曾判定不做')
  assert.equal(verdictPastLabel('go'), '旧记录')
  assert.equal(verdictPastLabel(''), '')
})

test('isVerdict：只认 VERDICTS 里的三档，旧值与空值都不算', () => {
  for (const v of VERDICTS) assert.ok(isVerdict(v.value), `${v.value} 应该算合法`)
  for (const v of ['go', 'drop', '', undefined, null]) assert.ok(!isVerdict(v as string), `${v} 不该算合法`)
})
