import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  REVERSE_TYPES,
  extractCandidates,
  parseReverseDrafts,
  reverseMessages,
  typeOfName,
} from '../src/lib/settingReverse'

/** 第 11 批 #16：从正文反推设定草案 */

const ch = (index: number, content: string) => ({ index, content })

test('后缀推类型：长后缀优先，「青云宗门」不被「门」抢走', () => {
  assert.equal(typeOfName('青云宗'), '组织')
  assert.equal(typeOfName('青云宗门'), '组织')
  assert.equal(typeOfName('破晓丹'), '物品')
  assert.equal(typeOfName('黑风山'), '地名')
  assert.equal(typeOfName('李长老'), '称谓')
  // 只有后缀本身、没有前缀：不算名字
  assert.equal(typeOfName('宗门'), null)
  assert.equal(typeOfName('丹'), null)
  // 没有后缀：不给类型（靠引号那条路走）
  assert.equal(typeOfName('破晓'), null)
})

test('带后缀的专名：次数够才出，次数不够不出现', () => {
  const text = '他吃了破晓丹。破晓丹很苦。破晓丹没了。'
  const out = extractCandidates([ch(1, text)])
  assert.deepEqual(out.map((c) => c.name), ['破晓丹'])
  assert.equal(out[0].count, 3)
  assert.equal(out[0].type, '物品')
  assert.equal(out[0].firstIndex, 1)

  const few = extractCandidates([ch(1, '他吃了破晓丹。破晓丹很苦。')])
  assert.equal(few.length, 0)
})

test('结构字开头的不是专名：「这座山 / 一扇门」不进候选', () => {
  const text = '这座山很高。这座山很冷。这座山没人来过。'
  assert.equal(extractCandidates([ch(1, text)]).length, 0)
})

test('引号里的短语：两次以上也算（作者自己标了专名）', () => {
  const text = '他念了一句「天外飞声」。后来又提起「天外飞声」。'
  const out = extractCandidates([ch(1, text)], { minCount: 2 })
  assert.deepEqual(out.map((c) => c.name), ['天外飞声'])
  // 没有后缀，只能落「概念」
  assert.equal(out[0].type, '概念')
})

test('已知名字整词不出现；已知长词里包含的短词也不出现', () => {
  const text = '青云宗的人来了。青云宗又来了。青云宗还在。'
  const out = extractCandidates([ch(1, text)], { known: ['青云宗'] })
  assert.equal(out.length, 0)
  // 已知「青云宗门」时，「青云宗」这个短词也不再提（它不是新东西，是同一个东西的截断）
  const out2 = extractCandidates([ch(1, text)], { known: ['青云宗门'] })
  assert.equal(out2.length, 0)
})

test('被更长的候选整段盖住、次数还不更多的短词丢掉', () => {
  const text = '青云宗门开了。青云宗门关了。青云宗门没了。'
  const out = extractCandidates([ch(1, text)])
  assert.deepEqual(out.map((c) => c.name), ['青云宗门'])
})

test('次数与首现章：跨章累计，首现取最早那一章', () => {
  const out = extractCandidates([
    ch(2, '破晓丹。破晓丹。'),
    ch(1, '破晓丹。'),
    ch(3, '别的。'),
  ])
  assert.equal(out.length, 1)
  assert.equal(out[0].count, 3)
  assert.equal(out[0].firstIndex, 1)
})

test('依据句：截到 60 字，且是首次出现所在的那一句', () => {
  const long = '前面还有一句话。' + '他手里捏着破晓丹，指节发白。' + '后面又一句。'
  const out = extractCandidates([ch(1, long + '破晓丹。破晓丹。')])
  assert.ok(out[0].quote.includes('破晓丹'))
  assert.ok(out[0].quote.length <= 61, `依据句过长：${out[0].quote.length}`)
})

test('排序与上限：次数多的在前，条数被 limit 卡住', () => {
  const text = [
    '黑风山。黑风山。黑风山。黑风山。',
    '破晓丹。破晓丹。破晓丹。',
    '巡夜司。巡夜司。巡夜司。巡夜司。巡夜司。',
  ].join('')
  const out = extractCandidates([ch(1, text)])
  assert.deepEqual(out.map((c) => c.count), [5, 4, 3])
  assert.equal(extractCandidates([ch(1, text)], { limit: 2 }).length, 2)
})

test('给模型的提示词：带原词、带已知设定、带正文片段', () => {
  const msgs = reverseMessages(['破晓丹'], '【第 1 章】他吃了破晓丹。', ['青云宗'])
  assert.equal(msgs.length, 2)
  assert.equal(msgs[0].role, 'system')
  assert.ok(msgs[0].content.includes('JSON'))
  assert.ok(msgs[1].content.includes('破晓丹'))
  assert.ok(msgs[1].content.includes('青云宗'))
  assert.ok(msgs[1].content.includes('第 1 章'))
})

test('解析模型返回：去代码块 / 单词对象也收 / 不在名单或没定义的丢掉 / 类型非法归概念', () => {
  const raw = '```json\n[{"name":"破晓丹","type":"物品","definition":"一种让人清醒的丹。"}]\n```'
  const out = parseReverseDrafts(raw, ['破晓丹'])
  assert.equal(out.length, 1)
  assert.equal(out[0].definition, '一种让人清醒的丹。')

  const single = parseReverseDrafts('{"name":"破晓丹","type":"奇怪","definition":"一句。"}', ['破晓丹'])
  assert.equal(single[0].type, '概念')
  assert.ok(REVERSE_TYPES.includes(single[0].type))

  const noise = parseReverseDrafts(
    '好的，结果如下：\n[{"name":"破晓丹","definition":""},{"name":"没提过","type":"物品","definition":"编的。"}]',
    ['破晓丹'],
  )
  assert.equal(noise.length, 0)
})
