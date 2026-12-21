import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { CARD_W, cardHeight, factionCard, personCard, tierLadder, visualWidth, wrapText } from '../src/lib/export/card'

/** U-9：名片图导出的排版逻辑（画布那半在 e2e 里验） */

test('U-9 中文按 1 宽、西文按 0.55 宽', () => {
  assert.equal(Math.round(visualWidth('青云宗')), 3)
  assert.ok(visualWidth('abcd') < 3, '四个字母不到三个汉字的宽')
})

test('U-9 折行不丢字', () => {
  const text = '青云宗是天下第一宗门，以剑入道，不收外门弟子，只收愿意在剑冢守三年的人。'
  const rows = wrapText(text, 12)
  assert.ok(rows.length >= 3, `折成了 ${rows.length} 行`)
  assert.equal(rows.join(''), text, '拼回去要和原文一模一样')
  for (const r of rows) assert.ok(visualWidth(r) <= 12.01, r)
})

test('U-9 空值也给一行，卡片不会塌成一条线', () => {
  assert.deepEqual(wrapText('', 20), [''])
})

test('U-9 卡片高度随行数增长；没有字段时也够高', () => {
  const base = cardHeight({ kicker: 'k', title: 't', lines: [] })
  const more = cardHeight({
    kicker: 'k',
    title: 't',
    lines: [
      { label: 'a', value: 'x' },
      { label: 'b', value: 'y' },
    ],
  })
  assert.ok(more > base)
  assert.ok(base > 200 && base < 400)
  assert.equal(cardHeight({ kicker: 'k', title: 't', lines: [] }, CARD_W), base, '同输入同高度')
})

test('U-9 长文本让卡变高（不是被截断）', () => {
  const short = cardHeight({ kicker: 'k', title: 't', lines: [{ label: '定义', value: '短' }] })
  const long = cardHeight({ kicker: 'k', title: 't', lines: [{ label: '定义', value: '长'.repeat(300) }] })
  assert.ok(long > short + 100)
})

test('U-9 人物卡：按 CharacterRow 真实字段出卡', () => {
  const card = personCard('长夜', {
    name: '沈砚',
    role: '主角',
    faction: '青云宗',
    want: '查清师门灭门',
    obstacle: '仇人是他师父',
    relationCurve: '从信任到背叛',
    personality: '沉默，只在喝醉时多说两句',
    catchphrase: '先说清楚，再动手',
    firstChapter: 3,
  })
  assert.equal(card.title, '沈砚')
  assert.equal(card.sub, '主角 · 青云宗')
  assert.equal(card.kicker, '长夜 · 人物卡')
  assert.equal(card.lines.find((l) => l.label === '想要')?.value, '查清师门灭门')
  assert.equal(card.lines.find((l) => l.label === '阻碍')?.value, '仇人是他师父')
  assert.equal(card.lines.find((l) => l.label === '首次出场')?.value, '第 3 章')
  assert.equal(card.lines.find((l) => l.label === '性格')?.value, '沉默，只在喝醉时多说两句')
})

test('U-9 势力卡：盟友/敌对数组拼成顿号', () => {
  const card = factionCard('长夜', { name: '青云宗', type: '宗门', allies: ['天音阁'], enemies: ['血刀门', '影楼'] }, 12)
  assert.equal(card.title, '青云宗')
  assert.equal(card.sub, '宗门 · 12 人')
  assert.equal(card.lines.find((l) => l.label === '盟友')?.value, '天音阁')
  assert.equal(card.lines.find((l) => l.label === '敌对')?.value, '血刀门、影楼')
})

test('U-9 境界图：按顺序编号，带标志/条件/解锁卷', () => {
  const card = tierLadder('长夜', [
    { name: '炼气', mark: '气感初成', revealVolume: 1 },
    { name: '筑基', condition: '需在剑冢守三年' },
  ])
  assert.equal(card.sub, '2 阶')
  assert.equal(card.lines[0].label, '第 1 阶')
  assert.equal(card.lines[0].value, '炼气（气感初成 · 第 1 卷解锁）')
  assert.equal(card.lines[1].value, '筑基（需在剑冢守三年）')
})

test('U-9 境界图：没建等级也不出空图', () => {
  const card = tierLadder('长夜', [])
  assert.equal(card.lines.length, 1)
  assert.equal(card.lines[0].value, '还没建等级')
})
