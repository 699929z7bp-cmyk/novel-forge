import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { countByVolume, splitVolumes, volumeLabel } from '../src/lib/settingVolume'
import { templateCsv, templateFileName, templateHeader, templateSample } from '../src/lib/settingTemplate'

/** 第 7 批 #4 / #6：卷次视图与按序分卷 */

test('splitVolumes：5 条每卷 2 条 → 1,1,2,2,3', () => {
  assert.deepEqual(splitVolumes(5, 2), [1, 1, 2, 2, 3])
})

test('splitVolumes：正好整除不多出空卷', () => {
  assert.deepEqual(splitVolumes(4, 2), [1, 1, 2, 2])
})

test('splitVolumes：每卷条数 > 总数时全在第 1 卷', () => {
  assert.deepEqual(splitVolumes(3, 10), [1, 1, 1])
})

test('splitVolumes：每卷 0 / 负数 / NaN → 空数组（让调用方拒绝，而不是静默改成 1）', () => {
  assert.deepEqual(splitVolumes(5, 0), [])
  assert.deepEqual(splitVolumes(5, -3), [])
  assert.deepEqual(splitVolumes(5, Number.NaN), [])
})

test('splitVolumes：0 条 → 空数组', () => {
  assert.deepEqual(splitVolumes(0, 5), [])
})

test('splitVolumes：可以从第 N 卷起分', () => {
  assert.deepEqual(splitVolumes(3, 2, 4), [4, 4, 5])
})

test('countByVolume：未标（null / 空串 / 非数字）都算未标卷', () => {
  const rows = [{ revealVolume: 1 }, { revealVolume: 1 }, { revealVolume: null }, { revealVolume: '' }, { revealVolume: 'x' }]
  const t = countByVolume(rows)
  assert.equal(t.total, 5)
  assert.equal(t.unmarked, 3)
  assert.equal(t.byVolume.get(1), 2)
})

test('countByVolume：字符串卷号按数字归并（库里 1 与 "1" 是同一卷）', () => {
  const t = countByVolume([{ revealVolume: 1 }, { revealVolume: '1' }])
  assert.equal(t.byVolume.get(1), 2)
})

test('volumeLabel：null 是「未标卷」，不是「第 null 卷」', () => {
  assert.equal(volumeLabel(null), '未标卷')
  assert.equal(volumeLabel(undefined), '未标卷')
  assert.equal(volumeLabel(3), '第 3 卷')
})

/** 第 7 批 #5：导入模板 */

const FIELDS = [
  { key: 'name', label: '名称', type: 'text', placeholder: '青云宗' },
  { key: 'type', label: '类型', type: 'select', options: ['门派', '势力'] },
  { key: 'aliases', label: '别名', type: 'tags' },
  { key: 'order', label: '排序', type: 'number' },
  { key: 'definition', label: '定义', type: 'textarea' },
]

test('模板表头是中文标签（导入按标签认列），不是字段 key', () => {
  assert.deepEqual(templateHeader(FIELDS), ['名称', '类型', '别名', '排序', '定义'])
})

test('模板示例按类型给：下拉取第一个选项、标签用 | 拆、数字给 1', () => {
  const s = templateSample(FIELDS)
  assert.equal(s[0], '青云宗')
  assert.equal(s[1], '门派')
  assert.equal(s[2], '示例一|示例二')
  assert.equal(s[3], '1')
})

test('CSV 带 BOM（Excel 中文不乱码），两行三列都对得上', () => {
  const csv = templateCsv(FIELDS)
  assert.ok(csv.startsWith('\uFEFF'))
  const lines = csv.replace(/^\uFEFF/, '').trim().split('\n')
  assert.equal(lines.length, 2)
  assert.equal(lines[0], '"名称","类型","别名","排序","定义"')
})

test('值里有引号要转义成两个引号（不然导入列会错位）', () => {
  const csv = templateCsv([{ key: 'name', label: '名称', type: 'text', placeholder: '他说"走"' }])
  assert.ok(csv.includes('"他说""走"""'))
})

test('文件名带栏目名', () => {
  assert.equal(templateFileName('名词'), '导入模板-名词.csv')
})
