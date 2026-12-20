import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { computeAlarms, countWords, countWordsNoPunct, DEFAULT_ALARMS, type AlarmConfig, type CharacterRow } from '../src/lib/rules'
import { makeChapter } from './support'

const cfg: AlarmConfig = { ...DEFAULT_ALARMS }

const mkChar = (id: number, over: Partial<CharacterRow> = {}): CharacterRow => ({
  id,
  projectId: 1,
  name: `人物${id}`,
  aliases: [],
  role: '主角',
  want: '',
  obstacle: '',
  relationCurve: '',
  firstChapter: null,
  createdAt: 0,
  updatedAt: 0,
  ...over,
})

/** 造 N 章，index 从 1 升序；字段逐项覆盖 */
const mkChs = (n: number, over: (i: number) => Record<string, unknown> = () => ({})) =>
  Array.from({ length: n }, (_, i) => makeChapter(1, { index: i + 1, ...over(i) }))

test('空章节 / 空人物：一条报警都没有', () => {
  assert.deepEqual(computeAlarms([], [], cfg), [])
})

test('countWords：按非空白字符计数，空白与换行不计', () => {
  assert.equal(countWords('甲乙 丙\n丁'), 4)
  assert.equal(countWords(''), 0)
  assert.equal(countWords(null), 0)
  assert.equal(countWords(undefined), 0)
})

test('noPleasure：连续 3 章无爽点报红，2 章不断档不报', () => {
  const three = mkChs(3, () => ({ pleasureType: '', hookType: '悬念' }))
  const a = computeAlarms(three, [], cfg)
  assert.equal(a.length, 1)
  assert.equal(a[0].level, 'red')
  assert.equal(a[0].code, 'no-pleasure')
  assert.equal(a[0].chapterIndex, 1)

  const two = mkChs(2, () => ({ pleasureType: '', hookType: '悬念' }))
  assert.deepEqual(computeAlarms(two, [], cfg).filter((x) => x.code === 'no-pleasure'), [])
})

test('noHook：连续 5 章无钩子报红，4 章不报（阈值边界 ≥）', () => {
  const five = mkChs(5, () => ({ hookType: '', pleasureType: '升级' }))
  const a = computeAlarms(five, [], cfg)
  assert.equal(a.length, 1)
  assert.equal(a[0].level, 'red')
  assert.equal(a[0].code, 'no-hook')

  const four = mkChs(4, () => ({ hookType: '', pleasureType: '升级' }))
  assert.deepEqual(computeAlarms(four, [], cfg).filter((x) => x.code === 'no-hook'), [])
})

test('charGap：人物从未出场报黄；出场间隔超阈值报黄，间隔内不报', () => {
  const never = computeAlarms(mkChs(3), [mkChar(1)], cfg)
  const neverGap = never.filter((x) => x.code === 'char-gap')
  assert.equal(neverGap.length, 1)
  assert.equal(neverGap[0].level, 'yellow')

  // 第 1、23 章出场：中间空 21 章 > 20，报黄
  const wide = mkChs(23)
  wide[0].characterIds = [1]
  wide[22].characterIds = [1]
  const b = computeAlarms(wide, [mkChar(1)], cfg)
  assert.ok(b.some((x) => x.code === 'char-gap'))

  // 第 1、10 章出场：间隔 8 章 ≤ 20，不报人物缺口
  const close = mkChs(10)
  close[0].characterIds = [1]
  close[9].characterIds = [1]
  const c = computeAlarms(close, [mkChar(1)], cfg)
  assert.deepEqual(c.filter((x) => x.code === 'char-gap'), [])
})

test('wordDeviation：偏离超 30% 报黄，阈值内不报；目标字数非正不当分母', () => {
  const over = mkChs(1, () => ({ wordTarget: 3000, content: '甲'.repeat(4000), pleasureType: '升级', hookType: '悬念' }))
  const a = computeAlarms(over, [], cfg)
  assert.equal(a.length, 1)
  assert.equal(a[0].level, 'yellow')
  assert.equal(a[0].code, 'word-dev')

  const within = mkChs(1, () => ({ wordTarget: 3000, content: '乙'.repeat(2500), pleasureType: '升级', hookType: '悬念' }))
  assert.deepEqual(computeAlarms(within, [], cfg).filter((x) => x.code === 'word-dev'), [])

  // 目标字数 0 / 负数：跳过，不拿 0 当分母算偏离
  const bad = mkChs(2, (i) => ({ wordTarget: i === 0 ? 0 : -500, content: '丙'.repeat(4000), pleasureType: '升级', hookType: '悬念' }))
  assert.deepEqual(computeAlarms(bad, [], cfg).filter((x) => x.code === 'word-dev'), [])

  // 空正文：不参与字数偏离
  const empty = mkChs(1, () => ({ wordTarget: 3000, content: '', pleasureType: '升级', hookType: '悬念' }))
  assert.deepEqual(computeAlarms(empty, [], cfg).filter((x) => x.code === 'word-dev'), [])
})

test('排序：红先于黄，同色按章号升序', () => {
  const chs = mkChs(6, (i) => ({
    // 第 4–6 章无爽点 → 红，chapterIndex 4
    pleasureType: i >= 3 ? '' : '升级',
    hookType: '悬念',
    // 第 1 章字数偏离 → 黄，chapterIndex 1
    wordTarget: 3000,
    content: i === 0 ? '丁'.repeat(4000) : '戊'.repeat(3000),
  }))
  const a = computeAlarms(chs, [], cfg)
  const reds = a.filter((x) => x.level === 'red')
  const yellows = a.filter((x) => x.level === 'yellow')
  assert.ok(reds.length > 0 && yellows.length > 0)
  // 所有红排在黄前面
  assert.ok(a.indexOf(reds[0]) < a.indexOf(yellows[0]))
  // 同色内部按章号升序
  const redIdx = reds.map((x) => x.chapterIndex ?? 0)
  const yelIdx = yellows.map((x) => x.chapterIndex ?? 0)
  assert.deepEqual(redIdx, [...redIdx].sort((x, y) => x - y))
  assert.deepEqual(yelIdx, [...yelIdx].sort((x, y) => x - y))
})

test('字数两种口径：含标点数空白以外全部字符，不含标点只数文字与数字', () => {
  assert.equal(countWords('他走。'), 3, '含标点：句号也算一个')
  assert.equal(countWordsNoPunct('他走。'), 2, '不含标点：句号不算')
  assert.equal(countWords('他 走。\n'), 3, '空白两边都不算')
  assert.equal(countWordsNoPunct('他 走。\n'), 2)
  assert.equal(countWordsNoPunct('「别动！」他说。'), 4, '引号、感叹号都不算')
  assert.equal(countWordsNoPunct('Scene 12：雪'), 8, '英文与数字照数字母数字')
  assert.equal(countWordsNoPunct(''), 0)
  assert.equal(countWordsNoPunct(null), 0)
})
