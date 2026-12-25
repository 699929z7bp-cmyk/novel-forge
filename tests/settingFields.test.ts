import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SETTING_TITLE_KEY,
  fieldsOf,
  requiredKeysOf,
  schemaIssues,
  titleKeyOf,
  type SettingTabId,
} from '../src/lib/settingFields'

/** 第 9 批 #12：7 张设定表的字段级 schema 单一真源 */

const CTX = { chapterCount: 12, termTypes: ['人物', '地点'], factionNames: ['天枢宗', '夜行会'] }
const TABS = Object.keys(SETTING_TITLE_KEY) as SettingTabId[]

test('schema 自检：7 栏字段表本身没有矛盾', () => {
  assert.deepEqual(schemaIssues(CTX), [])
})

test('每一栏都有字段表（力量体系走等级行编辑，例外）', () => {
  for (const tab of TABS) {
    const fields = fieldsOf(tab, CTX)
    if (tab === '力量体系') {
      assert.equal(fields.length, 0, '力量体系不该有字段表')
    } else {
      assert.ok(fields.length >= 3, `${tab} 字段太少：${fields.length}`)
    }
  }
})

test('名字字段一定在字段表里：导入查重、模板、自检共用同一个答案', () => {
  for (const tab of TABS) {
    if (tab === '力量体系') continue
    const keys = fieldsOf(tab, CTX).map((f) => f.key)
    assert.ok(keys.includes(titleKeyOf(tab)), `${tab} 缺名字字段 ${titleKeyOf(tab)}`)
  }
})

test('必填字段：世界观是维度+内容，其余是各自的名字字段', () => {
  assert.deepEqual(requiredKeysOf('世界观', CTX), ['dimension', 'content'])
  assert.deepEqual(requiredKeysOf('势力', CTX), ['name'])
  assert.deepEqual(requiredKeysOf('金手指', CTX), ['name'])
  assert.deepEqual(requiredKeysOf('名词表', CTX), ['name'])
  assert.deepEqual(requiredKeysOf('约束词典', CTX), ['label'])
  assert.deepEqual(requiredKeysOf('数值表', CTX), ['name'])
  assert.deepEqual(requiredKeysOf('力量体系', CTX), [])
})

test('金手指：章号上限跟章数走，没有正文时不给 max', () => {
  const withCh = fieldsOf('金手指', { chapterCount: 12 }).find((f) => f.key === 'awakeningChapter')
  assert.equal(withCh?.max, 12)
  assert.ok(String(withCh?.hint).includes('12'))
  const noCh = fieldsOf('金手指', { chapterCount: 0 }).find((f) => f.key === 'awakeningChapter')
  assert.equal(noCh?.max, undefined)
})

test('势力：盟友 / 敌对用外来候选名，类型下拉跟内置类型一致', () => {
  const fields = fieldsOf('势力', CTX)
  const allies = fields.find((f) => f.key === 'allies')
  assert.deepEqual(allies?.suggest, ['天枢宗', '夜行会'])
  assert.equal(allies?.suggestFrom, '势力表')
  const enemies = fields.find((f) => f.key === 'enemies')
  assert.deepEqual(enemies?.suggest, ['天枢宗', '夜行会'])
  const type = fields.find((f) => f.key === 'type')
  assert.ok(type?.options?.includes('宗门'))
})

test('名词表：类型下拉用传进来的类型表，不写死', () => {
  const fields = fieldsOf('名词表', { termTypes: ['功法'] })
  assert.deepEqual(fields.find((f) => f.key === 'type')?.options, ['功法'])
})

test('力量体系没有字段表，不能靠 fieldsOf 长出字段', () => {
  assert.deepEqual(fieldsOf('力量体系', CTX), [])
})

test('每一栏的字段顺序稳定：导出列顺序就是它', () => {
  assert.deepEqual(
    fieldsOf('数值表').map((f) => f.key),
    ['name', 'value', 'unit', 'unitAliases', 'tolerance', 'note', 'lifecycle']
  )
  assert.deepEqual(
    fieldsOf('约束词典').map((f) => f.key),
    ['label', 'abilityKeyword', 'forbidKeyword', 'note', 'enabled', 'lifecycle']
  )
})

test('字段 key 不会撞到库里的系统列', () => {
  const reserved = new Set(['id', 'projectId', 'createdAt', 'updatedAt', 'order', 'revealVolume'])
  for (const tab of TABS) {
    for (const f of fieldsOf(tab, CTX)) {
      if (reserved.has(f.key)) assert.ok(f.key === 'revealVolume', `${tab} 用了保留列 ${f.key}`)
    }
  }
})
