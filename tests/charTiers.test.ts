import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CHAR_TIERS,
  TIER_DEFS,
  inferTier,
  isBlankRow,
  isTier,
  missingMust,
  missingShould,
  tierConflict,
  tierNudge,
  tierOrderOf,
  tierProgress,
  tierSummary,
} from '../src/lib/charTiers.ts'

test('三档都在：主角 / 配角 / 小配角，顺序固定', () => {
  assert.deepEqual([...CHAR_TIERS], ['主角', '配角', '小配角'])
})

test('必填项数就是 6 / 4 / 3 —— 这是「作者要填多少」的硬承诺', () => {
  assert.equal(TIER_DEFS['主角'].must.length, 6)
  assert.equal(TIER_DEFS['配角'].must.length, 4)
  assert.equal(TIER_DEFS['小配角'].must.length, 3)
})

test('三档字段不重叠、并集是完整的 14 项', () => {
  for (const t of CHAR_TIERS) {
    const d = TIER_DEFS[t]
    const all = [...d.must, ...d.should, ...d.may]
    assert.equal(new Set(all).size, all.length, `${t} 有重复 key`)
  }
  const union = new Set(CHAR_TIERS.flatMap((t) => tierOrderOf(t)))
  assert.equal(union.size, 14)
})

test('每一档必填里都有姓名和功能位：没这两项，档案挂不上任何东西', () => {
  for (const t of CHAR_TIERS) {
    assert.ok(TIER_DEFS[t].must.includes('name'), `${t} 缺姓名`)
    assert.ok(TIER_DEFS[t].must.includes('role'), `${t} 缺功能位`)
  }
})

test('小配角不要求弧光和小传：他就不该被写成长篇', () => {
  assert.ok(!TIER_DEFS['小配角'].must.includes('arc'))
  assert.ok(!TIER_DEFS['小配角'].must.includes('background'))
  assert.ok(TIER_DEFS['小配角'].must.includes('personality'))
})

test('主角必须写弧光：这是全书走向，漏了就没法写', () => {
  assert.ok(TIER_DEFS['主角'].must.includes('arc'))
  assert.ok(TIER_DEFS['主角'].must.includes('relationCurve'))
})

test('isTier 只认三个中文值，别把别的字符串放进来', () => {
  assert.equal(isTier('主角'), true)
  assert.equal(isTier('主要对手'), false)
  assert.equal(isTier(''), false)
  assert.equal(isTier(null), false)
})

test('老数据没有 tier：功能位是主角就推断主角，其余一律配角', () => {
  assert.equal(inferTier({ role: '主角' }), '主角')
  assert.equal(inferTier({ role: '助力者' }), '配角')
  assert.equal(inferTier({}), '配角')
  assert.equal(inferTier({ tier: '小配角', role: '主角' }), '小配角')
})

test('missingMust 认空格、认空数组、认 null —— 半角空白不算填了', () => {
  assert.deepEqual(missingMust({ name: '', role: '助力者', want: '  ', obstacle: null }, '配角'), [
    'name',
    'want',
    'obstacle',
  ])
})

test('missingMust 的数组字段：空数组算没填', () => {
  assert.deepEqual(missingMust({ name: '阿七', role: '助力者', aliases: [] }, '小配角'), ['personality'])
})

test('tierProgress 的 done 是「必填已填几项」', () => {
  assert.deepEqual(tierProgress({ name: '阿七', role: '助力者', want: '活下来', obstacle: '追兵' }, '配角'), {
    done: 4,
    total: 4,
  })
  assert.deepEqual(tierProgress({ name: '阿七' }, '配角'), { done: 1, total: 4 })
})

test('missingShould 只算建议项，不影响保存', () => {
  const row = { name: '阿七', role: '助力者', want: '活下来', obstacle: '追兵' }
  assert.equal(missingShould(row, '配角').includes('faction'), true)
  assert.equal(missingMust(row, '配角').length, 0)
})

test('档位和功能位打架：主角档配非主角功能位要报警', () => {
  assert.ok(tierConflict({ tier: '主角', role: '助力者' }))
  assert.ok(tierConflict({ tier: '小配角', role: '主角' }))
  assert.equal(tierConflict({ tier: '配角', role: '助力者' }), null)
  assert.equal(tierConflict({ tier: '主角', role: '主角' }), null)
})

test('isBlankRow：只有 projectId / role / tier 的新卡算空', () => {
  assert.equal(isBlankRow({ projectId: 1, role: '助力者', tier: '配角' }), true)
  assert.equal(isBlankRow({ projectId: 1, role: '助力者', tier: '配角', name: '阿七' }), false)
})

test('tierSummary 统计每档人数与「必填齐了」的人', () => {
  const rows = [
    { role: '主角', want: 'a', obstacle: 'b', relationCurve: 'c', arc: 'd', name: '甲' },
    { role: '助力者', tier: '小配角', name: '乙', personality: '外冷' },
    { role: '助力者' },
  ]
  const s = tierSummary(rows as never)
  assert.equal(s[0].tier, '主角')
  assert.equal(s[0].count, 1)
  assert.equal(s[0].done, 1)
  // 没写档位、也没写姓名的那行推断成配角，必填一项都没齐
  assert.equal(s[1].tier, '配角')
  assert.equal(s[1].count, 1)
  assert.equal(s[1].done, 0)
  // 显式写了小配角那行：姓名 / 功能位 / 性格都在，必填是齐的
  assert.equal(s[2].tier, '小配角')
  assert.equal(s[2].count, 1)
  assert.equal(s[2].done, 1)
})

test('tierNudge：主角写了弧光却漏出场章，提醒补一个', () => {
  assert.equal(tierNudge({ arc: '从隐忍到担当', firstChapter: null }, '主角'), '主角档已经写了弧光，再补一个「计划首次出场章」—— 弧光从第几章开始变，体检才排得出来。')
  assert.equal(tierNudge({ arc: '从隐忍到担当', firstChapter: 12 }, '主角'), null)
})

test('tierNudge：配角写了弧光却没写关系曲线，提醒关系线更常用', () => {
  assert.ok(tierNudge({ arc: '独自远走', relationCurve: '' }, '配角')?.includes('关系变化曲线'))
})

test('tierNudge：小配角写了小传漏了性格，提醒一句性格更有用', () => {
  assert.ok(tierNudge({ background: '青石镇的铁匠', personality: '   ' }, '小配角')?.includes('性格'))
})

test('tierNudge：什么都没写时不叨叨（那是必填账本的事）', () => {
  assert.equal(tierNudge({}, '主角'), null)
  assert.equal(tierNudge({ arc: '', firstChapter: null }, '主角'), null)
})
