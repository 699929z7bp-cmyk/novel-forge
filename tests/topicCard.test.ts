import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { topicCardText, words } from '../src/lib/topicCard'
import { examplesFor } from '../src/lib/pitchExamples'

test('选题卡：字数换成人话，不出现 1500000 字这种读不完的数字', () => {
  assert.equal(words(0), '')
  assert.equal(words(800), '800 字')
  assert.equal(words(10000), '1 万字')
  assert.equal(words(15000), '1.5 万字')
  assert.equal(words(1500000), '150 万字')
  assert.equal(words(1250000), '125 万字')
})

test('选题卡：空字段整行省略，不留「题材： /」这种半截话', () => {
  const text = topicCardText({ title: '规则怪谈物业' })
  assert.equal(text, '《规则怪谈物业》')
})

test('选题卡：完整字段按固定顺序排，方便对方一眼扫完', () => {
  const text = topicCardText({
    title: '规则怪谈物业',
    genreGroup: '都市',
    subGenres: ['都市异能', '灵气复苏'],
    tags: ['规则怪谈', '职场'],
    channel: '男频免费',
    topicLine: '一张能看见未来 24 小时报修单的值班表',
    pitch: '被业主投诉到想辞职的夜班物业，被困在整栋楼变成怪谈的公寓里。',
    targetWords: 600000,
    chapterWords: 2000,
    dailyWords: 6000,
    passed: 7,
    total: 8,
  })
  const lines = text.split('\n')
  assert.equal(lines[0], '《规则怪谈物业》')
  assert.equal(lines[1], '题材：都市 / 都市异能、灵气复苏')
  assert.equal(lines[2], '标签：规则怪谈、职场')
  assert.equal(lines[3], '频道：男频免费')
  assert.equal(lines[4], '一句话：一张能看见未来 24 小时报修单的值班表')
  assert.equal(lines[5], '卖点：被业主投诉到想辞职的夜班物业，被困在整栋楼变成怪谈的公寓里。')
  assert.equal(lines[6], '篇幅：目标 60 万字 · 单章 2000 字 · 日更 6000 字')
  assert.equal(lines[7], '体检：7/8')
  // 没填平台时不多出一行空标签
  assert.ok(!text.includes('平台：'), '没填平台不该出现平台行')
})

test('选题卡：填了平台就紧跟频道一行（P2-2）', () => {
  const lines = topicCardText({ title: '规则怪谈物业', channel: '男频', platform: '番茄' }).split('\n')
  const at = lines.indexOf('频道：男频')
  assert.notEqual(at, -1, '先有频道行')
  assert.equal(lines[at + 1], '平台：番茄')
})

test('选题卡：没书名给占位，不输出空括号', () => {
  assert.equal(topicCardText({}).split('\n')[0], '《未命名》')
})

test('卖点示例：任何大类都给满 5 条，同大类排前面', () => {
  const all = examplesFor(undefined)
  assert.equal(all.length, 5)
  const xuanhuan = examplesFor('玄幻')
  assert.equal(xuanhuan.length, 5)
  assert.equal(xuanhuan[0].genre, '玄幻')
  // 没有专属示例的大类也要有内容，不能给一个空抽屉
  const xianxia = examplesFor('仙侠')
  assert.equal(xianxia.length, 5)
  assert.ok(xianxia.every((x) => x.line && x.note))
})
test('选题卡：体检一行合成合计 + 两层原数，不再单独报「立项」', () => {
  // 表单 7/7 + 证据 2/4：外面看 9/11，括号里留两层，编辑不用自己加
  const merged = topicCardText({ title: '修剑人', passed: 7, total: 7, evidence: { done: 2, total: 4 } })
  assert.match(merged, /^体检：9\/11（表单 7\/7 · 证据 2\/4）$/m)
  assert.ok(!merged.includes('立项：'), '「立项」那行已经并进体检，不该再出现')

  const full = topicCardText({ title: '修剑人', passed: 8, total: 8, evidence: { done: 4, total: 4 } })
  assert.match(full, /^体检：12\/12（表单 8\/8 · 证据 4\/4）$/m)
  assert.ok(!full.includes('四环'), '旧的四环说法不该再出现')
  assert.ok(!full.includes('/100'), '不再输出百分制')

  // 只有证据、没有表单总数：不做加法，直接说证据几项
  assert.match(topicCardText({ title: '修剑人', evidence: { done: 3, total: 4 } }), /^体检：证据 3\/4$/m)

  // 只有表单：保持原样，不硬凑一个 11 出来
  assert.match(topicCardText({ title: '修剑人', passed: 6, total: 7 }), /^体检：6\/7$/m)

  // 两样都没有：整行不出现
  assert.ok(!topicCardText({ title: '老书' }).includes('体检：'))
})

