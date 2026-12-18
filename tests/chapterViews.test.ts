import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  EMPTY_VIEW_FILTER,
  filtersEqual,
  sanitizeFilter,
  sanitizeViews,
  saveViewInto,
  deleteViewFrom,
} from '../src/lib/chapterViews'

test('sanitizeViews：坏库 / 非数组返回空数组', () => {
  assert.deepEqual(sanitizeViews(undefined), [])
  assert.deepEqual(sanitizeViews('x'), [])
  assert.deepEqual(sanitizeViews(null), [])
})

test('sanitizeViews：清洗越界枚举、补默认名与时间', () => {
  const views = sanitizeViews([
    { id: 'a', name: '  A  ', filter: { fStatus: 'finished', q: 'x' }, savedAt: 'bad' },
  ])
  assert.equal(views.length, 1)
  assert.equal(views[0].id, 'a')
  assert.equal(views[0].name, 'A')
  assert.equal(views[0].filter.fStatus, 'all')
  assert.equal(views[0].filter.q, 'x')
  assert.equal(typeof views[0].savedAt, 'number')
})

test('saveViewInto：新增一条视图', () => {
  const filter: typeof EMPTY_VIEW_FILTER = { ...EMPTY_VIEW_FILTER, fStatus: 'done' }
  const views = saveViewInto([], '已定稿', filter)
  assert.equal(views.length, 1)
  assert.equal(views[0].name, '已定稿')
  assert.deepEqual(views[0].filter, filter)
})

test('saveViewInto：同名覆盖，不新增，只更新筛选与时间', () => {
  const a = saveViewInto([], '缺钩子', { ...EMPTY_VIEW_FILTER, fGap: 'hook' })
  const after = saveViewInto(a, '缺钩子', { ...EMPTY_VIEW_FILTER, fGap: 'people' })
  assert.equal(after.length, 1)
  assert.equal(after[0].filter.fGap, 'people')
  assert.equal(after[0].id, a[0].id)
})

test('deleteViewFrom：删除指定视图，其余保留', () => {
  const a = saveViewInto([], 'A', EMPTY_VIEW_FILTER)[0]
  const b = saveViewInto([], 'B', EMPTY_VIEW_FILTER)[0]
  const rest = deleteViewFrom([a, b], a.id)
  assert.equal(rest.length, 1)
  assert.equal(rest[0].id, b.id)
})

test('sanitizeFilter：越界枚举回 all，非串回默认', () => {
  const clean = sanitizeFilter({
    q: 42,
    fVolume: 7,
    fStatus: 'finished',
    fGap: 'missing',
    fHook: null,
    fPleasure: undefined,
    fBody: 'soon',
    fAlarm: 'pink',
  })
  assert.deepEqual(clean, EMPTY_VIEW_FILTER)
})

test('filtersEqual：逐项相等才一致', () => {
  assert.equal(filtersEqual(EMPTY_VIEW_FILTER, EMPTY_VIEW_FILTER), true)
  assert.equal(filtersEqual(EMPTY_VIEW_FILTER, { ...EMPTY_VIEW_FILTER, fStatus: 'done' }), false)
  assert.equal(filtersEqual({ ...EMPTY_VIEW_FILTER, q: 'a' }, { ...EMPTY_VIEW_FILTER, q: 'b' }), false)
})
