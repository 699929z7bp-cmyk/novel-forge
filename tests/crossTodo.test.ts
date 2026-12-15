import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { crossTodos } from '../src/lib/crossTodo'

const DAY = 864e5
const NOW = 1_700_000_000_000

const base = {
  dailyWords: 6000,
  todayWords: 0,
  lastWrite: NOW,
  dirDone: 10,
  dirTotal: 10,
  overdueForeshadows: 0,
  hasText: true,
}

test('达标且方向定完、无逾期伏笔的书不进红灯清单', () => {
  const list = crossTodos(
    [{ ...base, projectId: 1, title: '干净的书', todayWords: 6000 }],
    NOW,
  )
  assert.deepEqual(list, [])
})

test('没写过正文的筹备/新书：方向没填完不进红灯，也不报搁置', () => {
  const list = crossTodos(
    [{ ...base, projectId: 1, title: '筹备书', hasText: false, lastWrite: 0, todayWords: 0, dirDone: 0, dirTotal: 10 }],
    NOW,
  )
  assert.deepEqual(list, [])
})

test('搁置超 3 天判为 danger，今日差字数判为 warn', () => {
  const list = crossTodos(
    [
      { ...base, projectId: 1, title: '差字数', todayWords: 2000, lastWrite: NOW },
      { ...base, projectId: 2, title: '搁置', lastWrite: NOW - 5 * DAY },
    ],
    NOW,
  )
  assert.equal(list.length, 2)
  assert.equal(list[0].kind, 'stalled')
  assert.equal(list[0].tone, 'danger')
  assert.equal(list[1].kind, 'today-gap')
  assert.equal(list[1].tone, 'warn')
})

test('逾期伏笔与方向未定各成一条 warn 条目', () => {
  const list = crossTodos(
    [
      { ...base, projectId: 1, title: '伏笔', overdueForeshadows: 3, todayWords: 6000 },
      { ...base, projectId: 2, title: '方向', dirDone: 4, dirTotal: 10, todayWords: 6000 },
    ],
    NOW,
  )
  const kinds = list.map((x) => x.kind)
  assert.deepEqual(kinds, ['foreshadow', 'direction'])
  assert.ok(list.every((x) => x.tone === 'warn'))
  assert.equal(list[0].route, '/foreshadows')
  assert.equal(list[1].route, '/direction')
})

test('多条目按 danger 优先于 warn 排序，同一本书可同时有多条', () => {
  const list = crossTodos(
    [
      {
        ...base,
        projectId: 1,
        title: '问题书',
        lastWrite: NOW - 6 * DAY,
        dirDone: 2,
        dirTotal: 10,
        overdueForeshadows: 1,
      },
    ],
    NOW,
  )
  assert.deepEqual(list.map((x) => x.kind), ['stalled', 'foreshadow', 'direction'])
  assert.equal(list[0].tone, 'danger')
  assert.ok(list.slice(1).every((x) => x.tone === 'warn'))
})

test('完结书即使久未动笔也不进红灯', () => {
  const list = crossTodos(
    [
      { ...base, projectId: 1, title: '完结书', lastWrite: NOW - 60 * DAY, finished: true },
      { ...base, projectId: 2, title: '干净书', todayWords: 6000 },
    ],
    NOW,
  )
  assert.deepEqual(list, [])
})

test('方向填满但有红线：照样进红灯，文案说红线而不是「还没定完」', () => {
  const list = crossTodos(
    [{ ...base, projectId: 1, title: '红书', todayWords: 6000, dirBlocked: 1 }],
    NOW,
  )
  assert.equal(list.length, 1)
  assert.equal(list[0].kind, 'direction')
  assert.match(list[0].text, /红线/)
})
