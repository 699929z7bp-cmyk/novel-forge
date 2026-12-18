import test from 'node:test'
import assert from 'node:assert/strict'
import { aiHealth, reviseTemperature, validBaseUrl, DEFAULT_AI, type AiConfig } from '../src/lib/ai'
import { parseBenchmarkPaste } from '../src/lib/benchmarkPaste'
import { diffRank } from '../src/components/rankBits'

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
