import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  characterInFaction,
  factionKey,
  factionMembers,
  findFactionByName,
  strayFactionCharacters,
} from '../src/lib/factionMatch'

/** B2 / C-P0-2：阵营 = 自由文本 → 选择器，判定口径统一在这一处 */

test('factionKey：去首尾空白 + 去内部空白', () => {
  assert.equal(factionKey(' 青云宗 '), '青云宗')
  assert.equal(factionKey('青云 宗'), '青云宗')
  assert.equal(factionKey(null), '')
  assert.equal(factionKey(undefined), '')
})

test('id 命中就算：名字被改过也还认得出（改名级联的业务基础）', () => {
  assert.equal(characterInFaction({ faction: '旧名', factionId: 7 }, { id: 7, name: '新名' }), true)
})

test('名字命中就算：手打的历史数据（多空格）也能反查到', () => {
  assert.equal(characterInFaction({ faction: '青云 宗' }, { id: 3, name: '青云宗' }), true)
  assert.equal(characterInFaction({ faction: '青山宗' }, { id: 3, name: '青云宗' }), false)
})

test('没填阵营的人不挂到任何势力下（空串不等于空名字的势力）', () => {
  assert.equal(characterInFaction({ faction: '' }, { id: 1, name: '' }), false)
  assert.equal(characterInFaction({ faction: '   ' }, { id: 1, name: '青云宗' }), false)
})

test('factionMembers 按名字 + id 取人，顺序不变', () => {
  const members = factionMembers(
    [
      { id: 1, name: '甲', faction: '青云宗' },
      { id: 2, name: '乙', faction: '青山宗' },
      { id: 3, name: '丙', faction: '废名', factionId: 9 },
    ],
    { id: 9, name: '青云宗' },
  )
  assert.deepEqual(
    members.map((c) => c.name),
    ['甲', '丙'],
  )
})

test('findFactionByName：选择器回填 factionId 用，找不到给 null', () => {
  const facs = [
    { id: 1, name: '青云宗' },
    { id: 2, name: '血刀门' },
  ]
  assert.equal(findFactionByName(facs, ' 青云 宗 ')?.id, 1)
  assert.equal(findFactionByName(facs, '不存在'), null)
  assert.equal(findFactionByName(facs, ''), null)
})

test('strayFactionCharacters：只报「填了名字但势力表没有」的人', () => {
  const stray = strayFactionCharacters(
    [
      { id: 1, name: '甲', faction: '青云宗' },
      { id: 2, name: '乙', faction: '青云' },
      { id: 3, name: '丙', faction: '旧名', factionId: 5 },
      { id: 4, name: '丁', faction: '' },
      { id: 5, name: '戊', faction: '旧名', factionId: 999 },
    ],
    [
      { id: 5, name: '青云宗' },
      { id: 6, name: '血刀门' },
    ],
  )
  assert.deepEqual(
    stray.map((s) => s.id),
    [2, 5],
  )
  assert.equal(stray[0].faction, '青云')
})
