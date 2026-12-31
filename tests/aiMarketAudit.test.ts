import test from 'node:test'
import assert from 'node:assert/strict'
import { aiHealth, reviseTemperature, validBaseUrl, DEFAULT_AI, type AiConfig } from '../src/lib/ai'
import { parseBenchmarkPaste } from '../src/lib/benchmarkPaste'
import { diffRank } from '../src/components/rankBits'
import { benchKey, titleKey } from '../src/lib/benchKey'
import { dsSourceZh, dsStatusZh } from '../src/lib/daosearch'

const cfg = (patch: Partial<AiConfig> = {}): AiConfig => ({
  ...DEFAULT_AI,
  enabled: true,
  baseUrl: 'https://api.openai.com/v1',
  apiKey: 'sk-test',
  model: 'gpt-4o-mini',
  ...patch,
})

/* ---------- P1-A5 Base URL 校验 ---------- */

test('validBaseUrl：合法 http(s) 地址通过，缺协议 / 乱码 / 空串不通过', () => {
  assert.equal(validBaseUrl('https://api.openai.com/v1'), true)
  assert.equal(validBaseUrl('http://127.0.0.1:11434/v1'), true)
  assert.equal(validBaseUrl('api.openai.com/v1'), false)
  assert.equal(validBaseUrl('abc'), false)
  assert.equal(validBaseUrl(''), false)
  assert.equal(validBaseUrl('ftp://x.com'), false)
})

test('aiHealth：Base URL 格式错误时明确报「格式不对」，不再显示已开启', () => {
  const h = aiHealth(cfg({ baseUrl: 'not a url' }))
  assert.equal(h.ok, false)
  if (!h.ok) assert.match(h.why, /格式不对/)
  assert.equal(aiHealth(cfg()).ok, true)
})

/* ---------- P1-A4 改写温度 ---------- */

test('reviseTemperature：改写温度封顶 0.5，候选高温不带跑改写', () => {
  assert.equal(reviseTemperature(0.8), 0.5)
  assert.equal(reviseTemperature(1.4), 0.5)
  assert.equal(reviseTemperature(0.3), 0.3)
})

/* ---------- P1-V3 跌出榜单 ---------- */

test('diffRank：up / down / flat / 无历史不标，仍保持原语义', () => {
  assert.deepEqual(diffRank(10, 3), { kind: 'up', delta: 7 })
  assert.deepEqual(diffRank(3, 10), { kind: 'down', delta: 7 })
  assert.deepEqual(diffRank(5, 5), { kind: 'flat', delta: 0 })
  assert.equal(diffRank(5, undefined), null) // 跌出榜单由页面标 out，不是 diffRank 的 down
  assert.equal(diffRank(undefined, 5), null)
})

/* ---------- P0-V2 手动录入解析 ---------- */

test('parseBenchmarkPaste：竖线 / 制表符 / 中文逗号分隔，字数换算，状态归一', () => {
  const raw = [
    '诡秘之主 | 爱潜水的乌贼 | 446万字 | 连载',
    '斗破苍穹，天蚕土豆，530,完结',
    '凡人修仙传\t忘语\t700',
  ].join('\n')
  const rows = parseBenchmarkPaste(raw)
  assert.equal(rows.length, 3)
  assert.deepEqual(rows[0], { title: '诡秘之主', author: '爱潜水的乌贼', words: 446, status: '连载' })
  assert.deepEqual(rows[1], { title: '斗破苍穹', author: '天蚕土豆', words: 530, status: '完结' })
  assert.equal(rows[2].status, '连载') // 缺省状态按连载
})

test('parseBenchmarkPaste：只有书名必填，重复书名去重，空行跳过', () => {
  const raw = ['书名甲', '', '   ', '书名甲 | 别的作者', '书名乙||abc|completed'].join('\n')
  const rows = parseBenchmarkPaste(raw)
  assert.equal(rows.length, 2)
  assert.equal(rows[0].author, '佚名')
  assert.equal(rows[0].words, 0)
  assert.equal(rows[1].status, '完结') // completed → 完结
})

test('parseBenchmarkPaste：字数非法记 0、封顶 2000，与联网导入同口径', () => {
  const rows = parseBenchmarkPaste('A|甲|abc\nB|乙|99999\nC|丙|-5')
  assert.equal(rows[0].words, 0)
  assert.equal(rows[1].words, 2000)
  assert.equal(rows[2].words, 0) // 负数夹到 0
})

/* ---------- 0.9.2 批次 N：去重键 / 平台·状态中文名 ---------- */

test('titleKey：去空白转小写；空书名返回空串（调用方据此跳过）', () => {
  assert.equal(titleKey(' 长夜 行舟 '), '长夜行舟')
  assert.equal(titleKey('LONG Night'), 'longnight')
  assert.equal(titleKey(''), '')
  assert.equal(titleKey(undefined), '')
})

test('benchKey：同一本书跨平台不算同一本，缺平台退回书名键', () => {
  // 起点《长夜》与番茄《长夜》是两本书，不能因为同名就判重
  assert.notEqual(benchKey('长夜', 'qidian'), benchKey('长夜', 'fanqie'))
  assert.equal(benchKey('长夜', 'qidian'), 'qidian||长夜')
  // 没有平台（手动粘贴、旧数据）时只能按书名查
  assert.equal(benchKey('长夜'), titleKey('长夜'))
  assert.equal(benchKey('', 'qidian'), '')
})

test('dsSourceZh：认识的平台出中文名，不认识的 key 原样返回', () => {
  assert.equal(dsSourceZh('qidian'), '起点中文网')
  assert.equal(dsSourceZh('fanqie'), '番茄小说')
  assert.equal(dsSourceZh('qimao'), '七猫免费小说')
  assert.equal(dsSourceZh('some-new-site'), 'some-new-site')
  assert.equal(dsSourceZh(''), '')
})

test('dsStatusZh：完结 / 连载 / 断更三态，认不出的原样返回而不是一律说成连载', () => {
  assert.deepEqual(dsStatusZh('completed'), { zh: '完结', done: true, paused: false })
  assert.deepEqual(dsStatusZh('完结'), { zh: '完结', done: true, paused: false })
  assert.deepEqual(dsStatusZh('paused'), { zh: '断更', done: false, paused: true })
  assert.deepEqual(dsStatusZh('断更'), { zh: '断更', done: false, paused: true })
  assert.deepEqual(dsStatusZh('ongoing'), { zh: '连载', done: false, paused: false })
  assert.deepEqual(dsStatusZh('连载'), { zh: '连载', done: false, paused: false })
  // 认不出的源口径：原样显示，别假装知道
  assert.deepEqual(dsStatusZh('serializing-unknown'), { zh: 'serializing-unknown', done: false, paused: false })
  assert.deepEqual(dsStatusZh(''), { zh: '', done: false, paused: false })
})

test('parseBenchmarkPaste：状态写「断更 / 太监 / paused」记断更', () => {
  const rows = parseBenchmarkPaste(['甲|A|100|断更', '乙|B|200|太监', '丙|C|300|paused'].join('\n'))
  assert.equal(rows[0].status, '断更')
  assert.equal(rows[1].status, '断更')
  assert.equal(rows[2].status, '断更')
})
