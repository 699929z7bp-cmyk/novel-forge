/**
 * 第 4 批：口径一致性（P2-1 / P2-5）。
 *
 * 这两条都是「两处各算一套，算出来不一样」类的问题：
 *   1. 体检卡上的「未标释放卷 N 条」和自检里 volume 类条目，必须永远相等
 *   2. 「从未引用」要能数到数值表 —— 不然登记了 40 个数字、正文一个没用，自检看不见
 */
import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { auditSettings } from '../src/lib/settingAudit'
import { settingStatus } from '../src/lib/settingStatus'
import { unmarkedCount } from '../src/lib/revealVolume'

const empty = () => ({
  terms: [],
  factions: [],
  goldenFingers: [],
  characters: [],
  numerics: [],
  world: [],
  constraints: [],
  tiers: [],
  refs: {},
})

test('未标卷：五张表一起数，体检数字与自检 volume 条数相等', () => {
  const input = {
    ...empty(),
    terms: [{ id: 1, name: '青云宗', type: '组织', definition: 'x', revealVolume: null }],
    world: [{ id: 1, dimension: '地理', content: 'x', revealVolume: null }],
    factions: [{ id: 1, name: '甲宗', revealVolume: 2 }],
    goldenFingers: [{ id: 1, name: '系统', revealVolume: null }],
    tiers: [
      { name: '炼气', revealVolume: null },
      { name: '筑基', revealVolume: 1 },
    ],
  }
  const items = auditSettings(input as never)
  const vol = items.filter((i) => i.kind === 'volume')
  assert.equal(vol.length, 4, '名词 / 世界观 / 金手指 / 炼气 各一条')

  const s = settingStatus(input as never)
  assert.equal(s.unmarked, vol.length, '体检数字必须等于自检条数')
  assert.equal(unmarkedCount(input), vol.length, '共享口径自己也要对得上')
})

test('未标卷：标了卷的不算；0 不算「没标」（那是 range 的活，不重复报）', () => {
  const s = settingStatus({
    ...empty(),
    factions: [
      { name: '甲宗', revealVolume: 1 },
      { name: '乙宗', revealVolume: 0 },
      { name: '丙宗', revealVolume: null },
    ],
  } as never)
  assert.equal(s.unmarked, 1, '只有丙宗算没标')
})

test('从未引用：数值表不报（引用按名词匹配，数字按「值 + 单位」比对，交给正文对不上）', () => {
  // v26 改了口径：正文写「七栋」不会命中登记名「楼栋数」，每条数字都会永远挂在未引用里，
  // 清单失去可信度。数值是否被写错，由「正文对不上」的数值冲突扫描负责。
  const items = auditSettings({
    ...empty(),
    numerics: [{ id: 7, name: '楼栋数', value: 12, unit: '栋' }],
    refs: { numerics: new Map() },
  } as never)
  assert.equal(items.filter((i) => i.kind === 'unused').length, 0)
})

test('从未引用：没建索引（refs 里没给 numerics）就不报，不误伤', () => {
  const items = auditSettings({
    ...empty(),
    numerics: [{ id: 7, name: '楼栋数', value: 12, unit: '栋' }],
  } as never)
  assert.equal(items.filter((i) => i.kind === 'unused').length, 0)
})
