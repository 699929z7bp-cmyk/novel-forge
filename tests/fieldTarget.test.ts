import test from 'node:test'
import assert from 'node:assert/strict'
import { trackField, KEEP_SEL } from '../src/lib/fieldTarget.ts'

/** 造一个只够 trackField 用的假元素：closest / matches / querySelector / getAttribute */
function fakeEl(opts: {
  selfText?: boolean
  box?: { field?: string; settingField?: string | null; inner?: unknown } | null
  keep?: boolean
}) {
  const box = opts.box
  const el = {
    tagName: 'INPUT',
    closest(sel: string) {
      if (sel === KEEP_SEL) return opts.keep ? {} : null
      if (!box) return null
      return {
        getAttribute(name: string) {
          if (name === 'data-setting-field') return box.settingField ?? null
          if (name === 'data-field') return box.field ?? null
          return null
        },
        querySelector() {
          return box.inner ?? null
        },
      }
    },
    matches(sel: string) {
      return opts.selfText === true && sel === 'input,textarea'
    },
  }
  return el
}

test('点素材面板自己的搜索框：不动目标（keep）', () => {
  const r = trackField(fakeEl({ keep: true, box: { field: 'content' } }), () => 'text')
  assert.deepEqual(r.act, 'keep')
})

test('点空白处（不在任何字段里）：也不动目标', () => {
  const r = trackField(fakeEl({ box: null }), () => 'text')
  assert.deepEqual(r.act, 'keep')
})

test('字段容器没写 key：不动目标', () => {
  const r = trackField(fakeEl({ box: { field: undefined } }), () => 'text')
  assert.deepEqual(r.act, 'keep')
})

test('认得 key 但插不进去（下拉 / 标签）：清空', () => {
  const r = trackField(fakeEl({ box: { field: 'role' } }), () => 'other')
  assert.deepEqual(r.act, 'clear')
})

test('不认识的 key：宁可不动，不乱清', () => {
  const r = trackField(fakeEl({ box: { field: 'zzz' } }), () => 'unknown')
  assert.deepEqual(r.act, 'keep')
})

test('落在能写长文的一格：set，key 与元素都带回来', () => {
  const inner = { tagName: 'TEXTAREA' }
  const r = trackField(fakeEl({ box: { field: 'background', inner } }), () => 'text')
  assert.equal(r.act, 'set')
  if (r.act === 'set') {
    assert.equal(r.key, 'background')
    assert.equal(r.el, inner)
  }
})

test('元素自己就是 textarea（设定页 content）：直接用它，不再往下找', () => {
  const r = trackField(fakeEl({ selfText: true, box: { settingField: 'content' } }), () => 'text')
  assert.equal(r.act, 'set')
  if (r.act === 'set') assert.equal(r.key, 'content')
})

test('data-setting-field 优先于 data-field（设定页外层同时有两层时）', () => {
  const r = trackField(fakeEl({ box: { field: 'x', settingField: 'content', inner: {} } }), () => 'text')
  assert.equal(r.act === 'set' ? r.key : '', 'content')
})
