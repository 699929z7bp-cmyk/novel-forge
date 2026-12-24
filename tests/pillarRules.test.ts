import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  emotionOf,
  keywordsOf,
  pillarRuleCounts,
  runPillarChecks,
  type PillarChapter,
} from '../src/lib/pillarRules'

/** 补到 100 字以上（短于 100 字的章节不参与统计）；填充语只补一次，别把正文一起重复 */
const FILLER = "天地玄黄宇宙洪荒日月盈昃辰宿列张寒来暑往秋收冬藏闰余成岁律吕调阳云腾致雨露结为霜"
const pad = (s: string) => `${s}。${FILLER.repeat(4)}`

const ch = (index: number, body: string): PillarChapter => ({ id: index * 10, index, content: pad(body) })

test('关键词切分：母题拆成两半，长串带二字滑窗', () => {
  const a = keywordsOf('复仇与认命')
  assert.ok(a.includes('复仇'))
  assert.ok(a.includes('认命'))
  const b = keywordsOf('退婚逆袭')
  assert.ok(b.includes('退婚逆袭'))
  assert.ok(b.includes('退婚'))
  assert.ok(b.includes('逆袭'))
  assert.deepEqual(keywordsOf('  ，。 '), [])
})

test('情绪词表：按 key 命中优先，判不出就返回 null', () => {
  assert.equal(emotionOf('肃杀冷冽')?.key, '肃杀')
  assert.equal(emotionOf('爽')?.key, '爽')
  assert.equal(emotionOf('说不清'), null)
  assert.equal(emotionOf(''), null)
})

test('第一人称：整章没有「我」要报，有就不报', () => {
  const pillars = { 'narr.pov': '第一人称' }
  const bad = runPillarChecks({ chapters: [ch(1, '风从北边来')], pillars })
  assert.equal(bad.filter((i) => i.key.startsWith('pillar|pov')).length, 1)
  const ok = runPillarChecks({ chapters: [ch(1, '我从风里走过')], pillars })
  assert.equal(ok.filter((i) => i.key.startsWith('pillar|pov')).length, 0)
})

test('第三人称：「我」压过「他/她」才报，对话多但他人称足不报', () => {
  const pillars = { 'narr.pov': '第三人称' }
  const bad = runPillarChecks({ chapters: [ch(1, `${'我'.repeat(15)}他她`)], pillars })
  assert.equal(bad.filter((i) => i.key.startsWith('pillar|pov')).length, 1)
  assert.match(bad[0].title, /我」出现 15 次/)
  const ok = runPillarChecks({ chapters: [ch(1, `${'我'.repeat(3)}${'他'.repeat(20)}`)], pillars })
  assert.equal(ok.filter((i) => i.key.startsWith('pillar|pov')).length, 0)
})

test('情绪内核：覆盖不到一半才报，且只报一条', () => {
  const pillars = { 'emo.core': '肃杀' }
  const cold = runPillarChecks({ chapters: [ch(1, '刀光'), ch(2, '风起'), ch(3, '云散'), ch(4, '雨落')], pillars })
  const emo = cold.filter((i) => i.key.startsWith('pillar|emo'))
  assert.equal(emo.length, 1)
  assert.match(emo[0].title, /只落在 1\/4 章/)
  const warm = runPillarChecks({ chapters: [ch(1, '刀光'), ch(2, '血'), ch(3, '云散'), ch(4, '冷')], pillars })
  assert.equal(warm.filter((i) => i.key.startsWith('pillar|emo')).length, 0)
})

test('主题母题：全书没提是红灯，只有前 3 章没提是黄灯', () => {
  const pillars = { 'core.theme': '复仇与认命' }
  const none = runPillarChecks({ chapters: [ch(1, '风'), ch(2, '雨'), ch(3, '雪')], pillars })
  const t1 = none.filter((i) => i.key.startsWith('pillar|theme'))
  assert.equal(t1.length, 1)
  assert.equal(t1[0].level, 'red')
  assert.equal(t1[0].key, 'pillar|theme|book')

  const late = runPillarChecks({ chapters: [ch(1, '风'), ch(2, '雨'), ch(3, '雪'), ch(4, '他想起复仇')], pillars })
  const t2 = late.filter((i) => i.key.startsWith('pillar|theme'))
  assert.equal(t2.length, 1)
  assert.equal(t2[0].level, 'yellow')
  assert.equal(t2[0].key, 'pillar|theme|head')

  const early = runPillarChecks({ chapters: [ch(1, '复仇的火'), ch(2, '雨')], pillars })
  assert.equal(early.filter((i) => i.key.startsWith('pillar|theme')).length, 0)
})

test('黄金三章卖点：一条没兑现 / 三条只兑现一条', () => {
  const pillars = { 'sell.list': '退婚逆袭\n系统面板\n宗门打脸' }
  const none = runPillarChecks({ chapters: [ch(1, '风'), ch(2, '雨'), ch(3, '雪')], pillars })
  const s1 = none.filter((i) => i.key.startsWith('pillar|sell'))
  assert.equal(s1.length, 1)
  assert.equal(s1[0].key, 'pillar|sell|none')

  const one = runPillarChecks({ chapters: [ch(1, '退婚那天的雨'), ch(2, '雪'), ch(3, '风')], pillars })
  const s2 = one.filter((i) => i.key.startsWith('pillar|sell'))
  assert.equal(s2.length, 1)
  assert.equal(s2[0].key, 'pillar|sell|one')

  const two = runPillarChecks({ chapters: [ch(1, '退婚那天的雨'), ch(2, '系统面板亮了')], pillars })
  assert.equal(two.filter((i) => i.key.startsWith('pillar|sell')).length, 0)
})

test('没正文 / 全是短章：一条都不报（不为空书制造噪音）', () => {
  const pillars = { 'narr.pov': '第一人称', 'core.theme': '复仇', 'emo.core': '肃杀', 'sell.list': '退婚' }
  assert.deepEqual(runPillarChecks({ chapters: [], pillars }), [])
  assert.deepEqual(runPillarChecks({ chapters: [{ id: 1, index: 1, content: '刚开个头' }], pillars }), [])
})

test('支柱没填：不做判断，也绝不报错', () => {
  assert.deepEqual(runPillarChecks({ chapters: [ch(1, '风')], pillars: {} }), [])
})

test('红灯排在黄灯前；分类计数能对上', () => {
  const pillars = { 'core.theme': '复仇', 'emo.core': '肃杀', 'sell.list': '退婚' }
  const list = runPillarChecks({ chapters: [ch(1, '风'), ch(2, '雨')], pillars })
  const firstRed = list.findIndex((i) => i.level === 'red')
  const lastYellow = list.map((i) => i.level).lastIndexOf('yellow')
  assert.ok(firstRed !== -1)
  assert.ok(firstRed < lastYellow)
  const counts = pillarRuleCounts(list)
  assert.equal(counts.theme, 1)
  assert.equal(counts.emo, 1)
  assert.equal(counts.sell, 1)
  assert.equal(counts.pov, 0)
  assert.equal(Object.values(counts).reduce((a, b) => a + b, 0), list.length)
})
