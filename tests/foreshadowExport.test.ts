import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { ForeshadowRow, VolumeRow } from '../src/db/types'
import { buildForeshadowCsv } from '../src/lib/export/foreshadow'

const f = (over: Partial<ForeshadowRow> = {}): ForeshadowRow => ({
  id: 1,
  projectId: 1,
  plantChapter: 3,
  content: '逗号,引号"和\n换行',
  planChapter: 8,
  resolved: false,
  note: '第 8 章用信带出来',
  createdAt: 0,
  updatedAt: 0,
  ...over,
})

const vol: VolumeRow = {
  id: 1,
  projectId: 1,
  index: 1,
  title: '第一卷',
  goal: '',
  conflict: '',
  climax: '',
  hook: '',
  fromChapter: 1,
  toChapter: 10,
  order: 1,
  createdAt: 0,
  updatedAt: 0,
}

const dec = (b: Uint8Array): string => new TextDecoder().decode(b.slice(3))

test('伏笔 CSV：文件名与人物清单同一套（作品名 + 时间戳）', () => {
  const named = buildForeshadowCsv([f()], [vol], 10, '雪落长安')
  assert.match(named.name, /^雪落长安-伏笔簿-第10章-\d{8}-\d{4}\.csv$/)
  // 没传作品名时退回「伏笔簿」，不留空文件名
  assert.match(buildForeshadowCsv([f()], [vol], 10).name, /^伏笔簿-伏笔簿-第10章-/)
})

test('伏笔 CSV：UTF-8 BOM + 中文表头，CSV 特殊字符按 RFC4180 转义', () => {
  const file = buildForeshadowCsv([f()], [vol], 10)
  assert.equal(file.mime, 'text/csv;charset=utf-8')
  assert.deepEqual([...file.bytes.slice(0, 3)], [0xef, 0xbb, 0xbf])
  const text = dec(file.bytes)
  assert.match(text, /^状态,伏笔内容,埋点章,计划回收章,实际回收章,逾期章数,所属卷,回收思路/)
  assert.match(text, /"逗号,引号""和\n换行"/)
  // 计划第 8 章、当前写到第 10 章 → 逾期，导出的状态与页面同一口径
  assert.match(text, /已逾期/)
  assert.match(text, /第一卷/)
})

test('伏笔 CSV：逾期与已回收分别标注，实际回收章随字段带出', () => {
  const rows = [
    f({ id: 1, planChapter: 5 }),
    f({ id: 2, planChapter: 20, resolved: true, resolvedChapter: 22 }),
    f({ id: 3, planChapter: null, content: '没排章的' }),
  ]
  const text = dec(buildForeshadowCsv(rows, [], 10).bytes)
  // 0.6.0 起与人物清单一致：文件以 CRLF 收尾，所以按行拆时要先丢掉末尾那个空串
  assert.ok(text.endsWith('\r\n'), '结尾应有换行')
  const lines = text.split('\r\n').filter(Boolean)
  assert.equal(lines.length, 4)
  // 逾期 → 未回收 → 已回收 的顺序，与页面列表一致
  assert.match(lines[1], /^已逾期,/)
  assert.match(lines[2], /^未回收,没排章的,3,,,0/)
  assert.match(lines[3], /^已回收,/)
  assert.match(lines[3], /,22,0,/)
})
