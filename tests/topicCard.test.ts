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
test('选题卡：有立项结论时单列一行，准入与否都说清楚', () => {
  const admitted = topicCardText({
    title: '修剑人',
    passed: 8,
    total: 8,
    rings: { total: 83, admitted: true, evidenceDone: 5, evidenceTotal: 5 },
  })
  assert.match(admitted, /立项：四环 83\/100 · 已准入/)

  const rejected = topicCardText({
    title: '修剑人',
    rings: { total: 62, admitted: false, evidenceDone: 3, evidenceTotal: 5 },
  })
  assert.match(rejected, /立项：四环 62\/100 · 未准入（门槛 80 · 证据 3\/5）/)

  // 没有四环记录的老书：整行不出现，不输出「四环 0/100」
  assert.ok(!topicCardText({ title: '老书' }).includes('立项：'))
})