import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  EVIDENCE_LABEL,
  extractCharacterCandidates,
  looksLikePerson,
} from '../src/lib/characterReverse'

/**
 * 从正文反推人物（B10 / C-P1-8）。
 * 口径：宁缺勿滥 —— 漏一个人只是没省事，多一个人就得替他写三件套。
 */

const ch = (index: number, content: string) => ({ index, content })

test('看起来像人名：姓氏开头 + 不是「的了是」这类切口，复姓也认', () => {
  assert.equal(looksLikePerson('周岚'), true)
  assert.equal(looksLikePerson('欧阳锋'), true) // 复姓吃掉两个字
  assert.equal(looksLikePerson('周'), false) // 单字太容易撞
  assert.equal(looksLikePerson('陈年'), false) // 在停用表里
  assert.equal(looksLikePerson('王的'), false) // 第二个字是切口
  assert.equal(looksLikePerson('周岚师兄'), false) // 超过 4 字，那是整句
  assert.equal(looksLikePerson('Alice'), false) // 只收中文
})

test('姓氏 + 称谓是强证据：不会被后面的动作词盖掉', () => {
  const out = extractCharacterCandidates([ch(1, '周岚师兄推门进来，抬手抖了抖伞上的雪。')], { minCount: 1 })
  assert.equal(out.length, 1)
  assert.equal(out[0].name, '周岚')
  assert.equal(out[0].evidence, 'title')
})

test('姓氏 + 动作也算：人名作主语时动作词是最常见的落点', () => {
  const out = extractCharacterCandidates([ch(1, '沈砚点头。')], { minCount: 1 })
  assert.equal(out[0].name, '沈砚')
  assert.equal(out[0].evidence, 'action')
})

test('引号里的名字也收：作者自己标了「这是个人」', () => {
  const out = extractCharacterCandidates([ch(1, '众人都叫他「白七」，没人知道真名。')], { minCount: 1 })
  assert.equal(out[0].name, '白七')
  assert.equal(out[0].evidence, 'quote')
})

test('次数与首现章按全书数：第二章才登场的不算第一章', () => {
  const out = extractCharacterCandidates(
    [ch(1, '顾长风说了一句。'), ch(2, '顾长风转身走了。顾长风又回头看了一眼。')],
    { minCount: 2 },
  )
  const gu = out.find((c) => c.name === '顾长风')
  assert.ok(gu)
  assert.equal(gu.count, 3)
  assert.equal(gu.firstIndex, 1)
})

test('默认 minCount=2：只出现一次的名字不给（避免把路过的词收进档案）', () => {
  const out = extractCharacterCandidates([ch(1, '陆行舟说。')])
  assert.equal(
    out.some((c) => c.name === '陆行舟'),
    false,
  )
})

test('已知名字不再提：正名 / 别名都传进来，命中就剔', () => {
  const out = extractCharacterCandidates([ch(1, '周岚说。周岚点头。')], { minCount: 1, known: ['周岚'] })
  assert.equal(out.length, 0)
})

test('依据句截到 60 字，且是名字所在的那一句', () => {
  // 短句：依据句 = 名字所在那整句，一句就是一句
  const short = extractCharacterCandidates([ch(1, '雪停了他才进门。周岚说了一句。后面还有别的。')], { minCount: 1 })
  assert.equal(short.find((c) => c.name === '周岚')?.quote, '周岚说了一句')
  // 长句：截到 60 字加省略号，不会把隔壁两句拖进来
  const long = '周岚说了' + '这'.repeat(80) + '。后面还有别的。'
  const zhou = extractCharacterCandidates([ch(1, long)], { minCount: 1 }).find((c) => c.name === '周岚')
  assert.ok(zhou)
  assert.equal(zhou.quote.length, 61)
  assert.ok(zhou.quote.endsWith('…'))
  assert.ok(!zhou.quote.includes('后面还有别的'))
})

test('排序与上限：次数多的在前，limit 截断', () => {
  const text = ['周岚说。', '周岚点头。', '周岚转身。', '沈砚说。', '沈砚点头。', '陆行舟说。'].join('')
  const all = extractCharacterCandidates([ch(1, text)], { minCount: 1 })
  assert.equal(all[0].name, '周岚')
  const cut = extractCharacterCandidates([ch(1, text)], { minCount: 1, limit: 2 })
  assert.equal(cut.length, 2)
})

test('三条证据都有中文名，列表上那枚小标不会空着', () => {
  assert.deepEqual(Object.keys(EVIDENCE_LABEL).sort(), ['action', 'quote', 'title'])
  assert.equal(
    Object.values(EVIDENCE_LABEL).every((s) => s.length >= 4),
    true,
  )
})
