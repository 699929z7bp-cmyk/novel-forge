import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { booksOf, universeHint, UNIVERSE_NOTE_MIN } from '../src/lib/universe'
import { contractTotals, daysUntil, expiryState, hasGuarantee, payByWords } from '../src/lib/contract'
import { ROLE_MATRIX, can, isReadOnly } from '../src/lib/permission'
import { PLANS, makeKey, planOf, seatRoom, verifyKey } from '../src/lib/license'
import { RISK_TERMS, scan, verdict } from '../src/lib/compliance'
import { buildTopicCsv } from '../src/lib/export/topicCsv'
import { parseProjectJson } from '../src/lib/import/projectJson'
import type { ContractRow, Project } from '../src/db/types'

const baseProject = (over: Partial<Project> = {}): Project => ({
  title: '守夜',
  genreGroup: '都市',
  subGenres: ['都市异能'],
  tags: [],
  pitch: '夜班物业靠值班表活下来。',
  channel: '短篇',
  targetWords: 30000,
  chapterWords: 2000,
  dailyWords: 4000,
  stockWords: 0,
  startDate: '2026-12-01',
  createdAt: 1,
  updatedAt: 1,
  ...over,
})

test('宇宙：按 universeId 归书，未挂的不会混进来', () => {
  const list = [baseProject({ title: 'A', universeId: 7 }), baseProject({ title: 'B', universeId: 7 }), baseProject({ title: 'C' })]
  assert.deepEqual(booksOf(list, 7).map((b) => b.project.title), ['A', 'B'])
  assert.equal(booksOf(list, 99).length, 0)
})

test('宇宙：共享设定不够长时提示，两本以上且写够才说「够用」', () => {
  const two = booksOf([baseProject({ universeId: 7 }), baseProject({ title: 'B', universeId: 7 })], 7)
  assert.match(universeHint([], ''), /还没有书/)
  assert.match(universeHint(two.slice(0, 1), ''), /只有一本/)
  assert.match(universeHint(two, '太短'), /建议写清/)
  assert.match(universeHint(two, 'x'.repeat(UNIVERSE_NOTE_MIN)), /够用/)
})

const TODAY = '2026-12-11'

test('合同：到期天数按整天算，今天到期是 0，已过期是负数', () => {
  assert.equal(daysUntil('2026-12-11', TODAY), 0)
  assert.equal(daysUntil('2026-12-21', TODAY), 10)
  assert.equal(daysUntil('2026-12-01', TODAY), -10)
  assert.equal(daysUntil('', TODAY), null)
  assert.equal(daysUntil('不是日期', TODAY), null)
})

test('合同：60 天内标 soon，过期标 expired，没填日期算 none', () => {
  assert.equal(expiryState('', TODAY), 'none')
  assert.equal(expiryState('2026-12-20', TODAY), 'soon')
  assert.equal(expiryState('2026-12-10', TODAY), 'expired')
  assert.equal(expiryState('2027-12-01', TODAY), 'ok')
})

test('合同：千字稿费只按已写字数结，没写就是 0', () => {
  assert.equal(payByWords(100000, 1000), 100000)
  assert.equal(payByWords(0, 1000), 0)
  assert.equal(payByWords(1000, 0), 0)
  assert.equal(payByWords(1500, 80), 120)
  assert.equal(hasGuarantee('买断'), true)
  assert.equal(hasGuarantee('保底+分成'), true)
  assert.equal(hasGuarantee('分成'), false)
})

test('合同：汇总只认有保底的合同，最近到期只挑过期/快到期', () => {
  const list: ContractRow[] = [
    { projectId: 1, platform: 'A', mode: '买断', guarantee: 30000, perThousand: 50, copyrightUntil: '2027-06-01', createdAt: 1, updatedAt: 1 },
    { projectId: 1, platform: 'B', mode: '分成', perThousand: 80, copyrightUntil: '2026-12-20', createdAt: 1, updatedAt: 1 },
    { projectId: 1, platform: 'C', mode: '分成', createdAt: 1, updatedAt: 1 },
  ]
  const t = contractTotals(list, TODAY)
  assert.equal(t.guarantee, 30000)
  assert.equal(t.byWords, 130)
  assert.deepEqual(t.nearest, { date: '2026-12-20', state: 'soon' })
  assert.equal(contractTotals([], TODAY).nearest, null)
})

test('权限：矩阵是唯一真源，只读唯一被拦', () => {
  assert.equal(can('作者', 'edit'), true)
  assert.equal(can('编辑', 'edit'), false)
  assert.equal(can('运营', 'ops'), true)
  assert.equal(can('只读', 'edit'), false)
  // 大纲卷纲归属 plan：作者 / 编辑可写，运营 / 只读只读
  assert.equal(can('作者', 'plan'), true)
  assert.equal(can('编辑', 'plan'), true)
  assert.equal(can('运营', 'plan'), false)
  assert.equal(can('只读', 'plan'), false)
  for (const role of Object.keys(ROLE_MATRIX) as Array<keyof typeof ROLE_MATRIX>) {
    assert.equal(isReadOnly(role), role === '只读')
  }
})

test('套餐：席位余量可为负，说明是「超了」而不是报错', () => {
  assert.equal(seatRoom('free', 1), 0)
  assert.equal(seatRoom('free', 3), -2)
  assert.equal(seatRoom('studio', 0), 10)
  assert.equal(planOf('pro').seats, 3)
  assert.equal(PLANS.length, 3)
})

test('许可证：自己生成的 key 能过，改一个字符过不了', () => {
  const k = makeKey('MOGAO2026')
  assert.equal(verifyKey(k), true)
  assert.equal(verifyKey(k.toLowerCase()), true)
  assert.equal(verifyKey(k.slice(0, -1) + 'Z'), false)
  assert.equal(verifyKey('随便写的'), false)
})

test('合规：高风险排在前，同词只报一次', () => {
  const text = '这个复仇故事里有自杀情节，自杀写了两遍，还有符咒驱邪。'
  const hits = scan(text)
  assert.equal(hits[0].level, 'high')
  assert.equal(hits.filter((h) => h.term === '自杀').length, 1)
  assert.ok(hits.every((h) => h.excerpt.length > h.term.length))
  assert.equal(scan('   ').length, 0)
  assert.ok(RISK_TERMS.length >= 20)
})

test('合规：结论句按最高风险给，不按命中数量', () => {
  assert.match(verdict([]).text, /没命中/)
  const low = scan('符咒驱邪')
  assert.equal(verdict(low).level, 'low')
  const high = scan('符咒驱邪，还有自杀')
  assert.equal(verdict(high).level, 'high')
})

test('清单 CSV：带 BOM，逗号与换行都转义，行数 = 书数 + 1', () => {
  const csv = buildTopicCsv([
    baseProject({ title: '甲,乙', pitch: '第一行\n第二行' }),
    baseProject({ title: '丙' }),
  ])
  const text = new TextDecoder('utf-8').decode(csv.bytes)
  assert.deepEqual([csv.bytes[0], csv.bytes[1], csv.bytes[2]], [0xef, 0xbb, 0xbf])
  assert.match(text, /^书名,/)
  assert.ok(text.includes('"甲,乙"'))
  assert.ok(text.includes('"第一行\n第二行"'))
  assert.equal(text.trimEnd().split('\r\n').length, 3)
  assert.match(csv.name, /csv$/)
})

test('JSON 回导：认自己的格式（project + content），坏文件给具体原因', () => {
  const ok = parseProjectJson(JSON.stringify({ schema: 1, project: { title: '守夜', genreGroup: '都市', subGenres: ['都市异能'], targetWords: 30000 }, chapters: [{ index: 2, title: '二', content: '正文' }, { index: 1, title: '一', content: '' }] }))
  assert.equal(ok.ok, true)
  if (ok.ok) {
    assert.equal(ok.data.chapters.length, 2)
    assert.deepEqual(ok.data.chapters.map((c) => c.index), [1, 2])
    assert.equal(ok.data.title, '守夜')
    assert.equal(ok.data.genreGroup, '都市')
    assert.deepEqual(ok.data.subGenres, ['都市异能'])
    assert.equal(ok.data.chapters[0].status, 'draft')
    assert.equal(ok.data.chapters[1].status, 'done')
  }
  assert.deepEqual(parseProjectJson('{'), { ok: false, reason: '不是合法 JSON，可能复制时少了括号' })
  assert.equal(parseProjectJson(JSON.stringify({ schema: 2, project: { title: 'x' } })).ok, false)
  assert.equal(parseProjectJson(JSON.stringify({ schema: 1, project: { title: '  ' } })).ok, false)
})