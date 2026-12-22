import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { CHAR_CSV_COLUMNS, buildCharacterListCsv, buildRelationsCsv } from '../src/lib/export/relations'
import type { CharacterRow, RelationRow } from '../src/db/types'

/**
 * 关系表 / 人物清单导出（B10 / C-P1-9）。
 * 这两张 CSV 是要拿去排版、发给合作者的，所以口径钉死：BOM + 中文表头 + RFC4180 转义。
 */

const text = (bytes: Uint8Array) => new TextDecoder('utf-8').decode(bytes)

const rel = (id: number, fromId: number, toId: number, type: string, extra: Partial<RelationRow> = {}): RelationRow =>
  ({ id, projectId: 1, fromId, toId, type, sinceChapter: null, note: '', createdAt: 1, updatedAt: 1, ...extra }) as RelationRow

const person = (id: number, name: string, extra: Partial<CharacterRow> = {}): CharacterRow =>
  ({
    id,
    projectId: 1,
    name,
    aliases: [],
    role: '助力者',
    want: '',
    obstacle: '',
    relationCurve: '',
    firstChapter: null,
    createdAt: 1000 + id,
    updatedAt: 1000 + id,
    ...extra,
  }) as CharacterRow

const nameOf = (id: number) => ({ 1: '周岚', 2: '沈砚', 3: '顾长风' })[id] ?? ''

test('关系表：BOM + 中文表头 + 一行一条，按「从」的姓名排', () => {
  const file = buildRelationsCsv([rel(1, 3, 1, '师徒', { sinceChapter: 2 }), rel(2, 1, 2, '对立', { sinceChapter: 1 })], nameOf, '长夜')
  const s = text(file.bytes)
  // TextDecoder 会把 BOM 吃掉，只能看原始字节
  assert.deepEqual([...file.bytes.slice(0, 3)], [0xef, 0xbb, 0xbf])
  const lines = s.replace(/^\uFEFF/, '').trim().split('\r\n')
  assert.equal(lines[0], '从,到,关系类型,建立章,备注')
  // 按拼音排：顾(gù) < 周(zhōu)，与建条顺序无关
  assert.equal(lines[1], '顾长风,周岚,师徒,2,')
  assert.equal(lines[2], '周岚,沈砚,对立,1,')
  assert.ok(file.name.startsWith('长夜-关系表-'))
  assert.ok(file.name.endsWith('.csv'))
})

test('关系表：逗号 / 引号 / 换行按 RFC4180 包起来，Excel 打开不错列', () => {
  const file = buildRelationsCsv([rel(1, 1, 2, '对手', { note: '欠他一命, 又说"不必还"\n下一章翻脸' })], nameOf, '长夜')
  const line = text(file.bytes).replace(/^\uFEFF/, '').trim().split('\r\n').slice(1).join('\r\n')
  assert.ok(line.includes('"欠他一命, 又说""不必还""'))
})

test('关系表：名字解析不到的边留空，不抛错（人进了回收站就会这样）', () => {
  const file = buildRelationsCsv([rel(1, 9, 1, '旧识')], nameOf, '长夜')
  assert.ok(text(file.bytes).includes(',周岚,旧识,'))
})

test('关系表 / 人物清单：没有内容时明确报错，不导出一张只有表头的空表', () => {
  assert.throws(() => buildRelationsCsv([], nameOf, '长夜'), /还没有关系/)
  assert.throws(() => buildCharacterListCsv([], '长夜'), /还没有人物/)
})

test('人物清单：14 个档案字段 + 实测三列，顺序与卡片一致', () => {
  const rows = [
    person(1, '周岚', { aliases: ['小周', '阿岚'], want: '找回名字', obstacle: '没人信他', relationCurve: '从怀疑到托付' }),
    person(2, '沈砚'),
  ]
  const measured = new Map([[1, { firstSeen: 1, hitCount: 7, chapterCount: 3 }]])
  const file = buildCharacterListCsv(rows, '长夜', measured)
  const lines = text(file.bytes).replace(/^\uFEFF/, '').trim().split('\r\n')
  assert.equal(lines.length, 3)
  const head = lines[0].split(',')
  assert.equal(head.length, 17)
  assert.deepEqual(head.slice(0, 3), ['姓名', '别名 / 称呼', '功能位'])
  assert.deepEqual(head.slice(-3), ['正文首现章', '正文次数', '出场章数'])
  assert.equal(head.length, CHAR_CSV_COLUMNS.length + 3)
  assert.ok(lines[1].startsWith('周岚,小周、阿岚,助力者,找回名字,没人信他,从怀疑到托付'))
  assert.ok(lines[1].endsWith(',1,7,3'))
  // 没实测到的人：三列留空，而不是 0 —— 0 会被误读成「第一章出现过」
  assert.ok(lines[2].endsWith(',,,'))
})
