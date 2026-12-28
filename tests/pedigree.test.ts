import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { arcOrder, roleCoverage, roleOk, pedigreeStats, pedigreeVerdict } from '../src/lib/pedigree'
import type { CharacterRow } from '../src/db/types'

const mk = (id: number, firstChapter: number | null): CharacterRow => ({
  id,
  projectId: 1,
  name: `c${id}`,
  aliases: [],
  role: '',
  want: '',
  obstacle: '',
  relationCurve: '',
  firstChapter,
  createdAt: 0,
  updatedAt: 0,
})

test('弧线排序：有出场章按章号在前，未出场统一置后', () => {
  const out = arcOrder([mk(3, null), mk(1, 5), mk(2, 2), mk(4, null)])
  assert.deepEqual(out.map((e) => e.char.id), [2, 1, 3, 4])
})

test('同章按本地 id 稳序；随附出场标记与三件套完成度', () => {
  const out = arcOrder([mk(5, 3), mk(6, 3)])
  assert.deepEqual(out.map((e) => e.char.id), [5, 6])
  assert.equal(out[0].onStage, true)
  assert.equal(out[0].three.filled, 0)
  assert.equal(arcOrder([mk(7, null)])[0].onStage, false)
})

test('弧线排序：正文实测优先于手填（B1 / C-P0-1）', () => {
  // 1 手填第 1 章但正文第 9 章才露面；2 手填第 5 章、正文第 2 章露面；3 手填第 3 章、正文没出现
  const seen = new Map<number, { firstSeen: number | null }>([
    [1, { firstSeen: 9 }],
    [2, { firstSeen: 2 }],
  ])
  const out = arcOrder([mk(1, 1), mk(2, 5), mk(3, 3)], seen)
  // 2（实测第 2 章）→ 3（没实测，按计划第 3 章）→ 1（实测第 9 章，手填的 1 不作数）
  assert.deepEqual(out.map((e) => e.char.id), [2, 3, 1])
  assert.deepEqual(out.map((e) => e.source), ['text', 'plan', 'text'])
  assert.equal(out[0].firstChapter, 2)
  assert.equal(out[0].plannedFirst, 5)
  // 手填第 3 章的那位：正文没出现，source=plan，章号仍按手填展示
  assert.equal(out[1].firstChapter, 3)
  assert.equal(out[1].firstSeen, null)
  assert.equal(out[2].firstSeen, 9)
  assert.equal(out[2].plannedFirst, 1)
})

test('弧线排序：不传实测索引时退回旧行为（按手填），source 标 plan/none', () => {
  const out = arcOrder([mk(1, null), mk(2, 4)])
  assert.deepEqual(out.map((e) => e.char.id), [2, 1])
  assert.deepEqual(out.map((e) => e.source), ['plan', 'none'])
  assert.equal(out[1].firstChapter, null)
})

const withRole = (id: number, role: string): CharacterRow => ({ ...mk(id, 1), role })

test('功能位配额：上下限都算，两个主角不再显示绿灯', () => {
  assert.equal(roleOk(1, 1, 1), true)
  assert.equal(roleOk(0, 1, 1), false)
  assert.equal(roleOk(2, 1, 1), false)

  const roles = roleCoverage([withRole(1, '主角'), withRole(2, '主角')])
  assert.equal(roles.find((r) => r.role === '主角')!.ok, false)
  const stats = pedigreeStats([withRole(1, '主角'), withRole(2, '主角')], [])
  assert.match(pedigreeVerdict(stats), /超配.*主角/)
})

test('0 人的功能位也留在配额里（B5：卡还在，才有地方点进去看空态）', () => {
  const roles = roleCoverage([])
  // 六个功能位一个都不能少：少一张卡就等于那个位置永远没人提醒
  assert.equal(roles.length, 6)
  assert.deepEqual(
    roles.map((r) => r.role),
    ['主角', '主要对手', '终极对手', '助力者', '情感线', '对照组'],
  )
  const none = roles.find((r) => r.role === '对照组')!
  assert.equal(none.count, 0)
  assert.equal(none.ok, false)
})

test('配额按 trim 过的功能位算 —— 筛选也得这么算，否则数字 2、筛出来 1', () => {
  const roles = roleCoverage([withRole(1, '主角'), withRole(2, '主角 ')])
  assert.equal(roles.find((r) => r.role === '主角')!.count, 2)
})

const withTier = (id: number, tier: string, role = '助力者'): CharacterRow => ({
  ...mk(id, 1),
  role,
  tier,
})

test('三件套分母只算主角 + 配角：小配角按档位不要弧线，不该被催', () => {
  // 1 个配角（三件套空着，要催）+ 2 个小配角（按 TIER_DEFS 只要 name/role/personality，不该催）
  const chars = [withTier(1, '配角', '主要对手'), withTier(2, '小配角'), withTier(3, '小配角')]
  const s = pedigreeStats(chars, [])
  assert.equal(s.total, 3)
  assert.equal(s.threeScope, 1)
  assert.equal(s.threeSkipped, 2)
  assert.deepEqual(s.threeMissing.map((c) => c.id), [1])
  assert.equal(s.threeDone, 0)
})

test('小配角写全了三件套也不进分母 —— 分子分母必须同一批人', () => {
  const full = { want: '想要', obstacle: '阻碍', relationCurve: '曲线' }
  const s = pedigreeStats(
    [
      { ...withTier(1, '配角', '主要对手'), ...full },
      { ...withTier(2, '小配角'), ...full },
    ],
    [],
  )
  assert.equal(s.threeScope, 1)
  assert.equal(s.threeDone, 1)
  assert.equal(s.threeSkipped, 1)
})

test('verdict 不复述配额数字：说清缺谁超谁，不再抄一遍「要 每卷 1 个 · 2 卷」', () => {
  const chars = [withRole(1, '主角'), withRole(2, '主要对手'), withRole(3, '主要对手'), withRole(4, '主要对手')]
  const v = pedigreeVerdict(pedigreeStats(chars, [], 2))
  assert.match(v, /功能位没对齐/)
  assert.match(v, /超配 主要对手/)
  assert.ok(!/要 每卷|现有 \d+ 个/.test(v), v)
})

test('主要对手配额跟卷数走：无卷至少 1 个，4 卷要 4 个', () => {
  const two = roleCoverage([withRole(1, '主要对手'), withRole(2, '主要对手')], 4)
  const foe = two.find((r) => r.role === '主要对手')!
  assert.equal(foe.min, 1)
  assert.equal(foe.max, 4)
  assert.equal(foe.ok, true)
  const five = roleCoverage(Array.from({ length: 5 }, (_, i) => withRole(i + 1, '主要对手')), 4)
  assert.equal(five.find((r) => r.role === '主要对手')!.ok, false)
  const none = roleCoverage([withRole(1, '主要对手')], 0).find((r) => r.role === '主要对手')!
  assert.equal(none.min, 1)
  assert.equal(none.label, '至少 1 个')
})