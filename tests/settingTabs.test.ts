import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db } from '../src/db/db'
import { SETTING_TABS, TABS, tabOfTable, tabUnit, tableOfTab } from '../src/lib/settingTabs'

/**
 * U-6：设定类型注册表。
 *
 * 这些断言看着琐碎，但每一条都对应一类真实事故：id 打错 → 点开那一栏白屏；
 * 量词漏写 → 导航上「12」被读成完成度；table 名写错 → 导入/回收站翻不出中文栏目。
 */

test('U-6 七个类型，id 不重复', () => {
  assert.equal(SETTING_TABS.length, 7)
  assert.equal(new Set(SETTING_TABS.map((t) => t.id)).size, 7)
})

test('U-6 顺序就是导航顺序（力量体系在第四个）', () => {
  assert.deepEqual(
    TABS,
    ['世界观', '势力', '金手指', '力量体系', '名词表', '约束词典', '数值表'],
  )
})

test('U-6 量词：力量体系数等级，其余数条目', () => {
  assert.equal(tabUnit('力量体系'), '级')
  for (const t of TABS) if (t !== '力量体系') assert.equal(tabUnit(t), '条', t)
  assert.equal(tabUnit('不存在的栏'), '条', '兜底不能是空字符串，否则导航上只剩一个数字')
})

test('U-6 每个 table 都是库里真实的表（防错字）', () => {
  const names = new Set(db.tables.map((t) => t.name))
  for (const t of SETTING_TABS) assert.ok(names.has(t.table), `${t.id} → ${t.table} 不在库里`)
})

test('U-6 表名 ↔ 栏目名 双向可逆', () => {
  for (const t of SETTING_TABS) {
    assert.equal(tableOfTab(t.id), t.table)
    assert.equal(tabOfTable(t.table), t.id)
  }
  assert.equal(tableOfTab('不存在'), null)
  assert.equal(tabOfTable('不存在'), null)
})
