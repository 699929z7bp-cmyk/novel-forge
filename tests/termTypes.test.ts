import test from 'node:test'
import assert from 'node:assert/strict'
import { LEGACY_TERM_TYPES, TERM_TYPES } from '../src/lib/options'
import { DEFAULT_TERM_TYPE, isLegacyTermType, legacyTermHint, termTypeOptions } from '../src/lib/termTypes'

test('名词类型：新建选项只给五类，人物 / 势力 / 功法 / 组织 都不在里面', () => {
  assert.deepEqual([...TERM_TYPES], ['地名', '物品', '概念', '称谓', '事件'])
  for (const bad of ['人物', '势力', '功法', '组织']) {
    assert.equal((TERM_TYPES as readonly string[]).includes(bad), false, `${bad} 不该还能新建`)
    assert.equal(isLegacyTermType(bad), true)
  }
  assert.deepEqual([...LEGACY_TERM_TYPES], ['人物', '势力', '功法', '其他', '组织'])
})

test('名词类型：库里的旧值补进下拉，老条目打开不会被改成「未选」', () => {
  const opts = termTypeOptions(['地名', '人物', '势力', '组织', '人物', ''])
  assert.deepEqual(opts.slice(0, 5), [...TERM_TYPES])
  assert.deepEqual(opts.slice(5), ['人物', '势力', '组织'])
})

test('名词类型：旧值给出具体去处，而不是一句「数据有问题」', () => {
  assert.match(legacyTermHint('人物'), /人物谱系/)
  assert.match(legacyTermHint('势力'), /势力/)
  assert.match(legacyTermHint('功法'), /概念|物品/)
  // 「组织」曾经是正式选项，和「名词表只收不是人、不是组织的词」自相矛盾；
  // 现在退成旧值，指向势力栏，别让同一条宗门在两处各长一份盟友表
  assert.match(legacyTermHint('组织'), /势力/)
  assert.equal(legacyTermHint('地名'), '')
})

test('名词类型：新条目默认落在五类里的第一类', () => {
  assert.equal(DEFAULT_TERM_TYPE, '地名')
  assert.equal(isLegacyTermType('地名'), false)
})
