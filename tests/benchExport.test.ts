import test from 'node:test'
import assert from 'node:assert/strict'
import { BENCH_COLUMNS, benchCsv, benchCsvBytes, benchFileName, benchMatrix, benchTsv, safeName } from '../src/lib/benchExport'
import type { BenchmarkRow } from '../src/db/types'

const row = (patch: Partial<BenchmarkRow> = {}): BenchmarkRow => ({
  id: 1,
  projectId: 1,
  title: '夜班保安异闻录',
  author: '老猫',
  words: 180,
  status: 'serial',
  favorites: 0,
  firstOrder: 0,
  dailyWords: 0,
  chapterWords: 0,
  rating: 0,
  tags: ['悬疑', '都市'],
  blurb: '',
  opening: '',
  pitchClash: false,
  createdAt: 1,
  updatedAt: 1,
  ...patch,
} as BenchmarkRow)

test('benchMatrix：列序固定，空格子留空而不是补 0', () => {
  const m = benchMatrix([row()])
  assert.equal(m.length, 1)
  assert.equal(m[0].length, BENCH_COLUMNS.length)
  assert.equal(m[0][0], '夜班保安异闻录')
  assert.equal(m[0][3], '180')
  // 首订 / 评分 / 日均 都没填：必须是空串 —— 补 0 会让读者以为「首订 0」
  assert.equal(m[0][8], '')
  assert.equal(m[0][9], '')
  assert.equal(m[0][10], '')
  assert.equal(m[0][5], '悬疑 都市')
})

test('benchCsv：表头中文、逗号与引号按 RFC 4180 转义、CRLF 结尾', () => {
  const csv = benchCsv([row({ title: '长夜,未眠', blurb: '他说"别回头"' })])
  const lines = csv.trimEnd().split('\r\n')
  assert.equal(lines.length, 2)
  assert.ok(lines[0].startsWith('书名,作者,平台'))
  assert.ok(lines[1].startsWith('"长夜,未眠",老猫,'))
  assert.ok(lines[1].includes('"他说""别回头"""'))
  assert.ok(csv.endsWith('\r\n'))
})

test('benchCsv：换行压成空格，一格不把 CSV 撑成两行', () => {
  const csv = benchCsv([row({ blurb: '第一行\n第二行' })])
  const lines = csv.trimEnd().split('\r\n')
  assert.equal(lines.length, 2)
  assert.ok(lines[1].includes('第一行 第二行'))
})

test('benchTsv：制表符分隔，含逗号的单元格不加引号', () => {
  const tsv = benchTsv([row({ title: '长夜,未眠' })])
  const lines = tsv.split('\r\n')
  assert.equal(lines.length, 2)
  assert.ok(lines[0].includes('\t'))
  assert.ok(lines[1].startsWith('长夜,未眠\t'))
})

test('benchCsvBytes：UTF-8 BOM 开头，Excel 才不会开成乱码', () => {
  const b = benchCsvBytes([row()])
  assert.deepEqual([b[0], b[1], b[2]], [0xef, 0xbb, 0xbf])
  const text = new TextDecoder().decode(b.slice(3))
  assert.ok(text.includes('夜班保安异闻录'))
})

test('benchFileName：书名里的 : / ? * 不留在文件名里', () => {
  assert.equal(safeName('长夜:未眠/上?'), '长夜未眠上')
  assert.equal(safeName(''), '未命名')
  assert.equal(benchFileName('长夜:未眠', '2026-12-31'), '长夜未眠-对标台账-2026-12-31.csv')
})

test('benchCsv：零本也给表头，导出不生成空文件', () => {
  const csv = benchCsv([])
  assert.equal(csv.trimEnd().split('\r\n').length, 1)
})
