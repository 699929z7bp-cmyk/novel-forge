import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PILLAR_DEFS,
  PILLAR_GATE_PCT,
  PILLAR_NEW_KEYS,
  overallPct,
  pillarGate,
  pillarValues,
  pillarsOf,
  toPillars,
} from '../src/lib/directionPillars'

const project = { genreGroup: '玄幻', subGenres: ['东方玄幻', '升级流'] }

const full = (): Record<string, string> => {
  const v: Record<string, string> = {}
  for (const p of PILLAR_DEFS) {
    for (const item of p.items) {
      v[item.key] = item.kind === 'lines' ? '一\n二\n三' : '填了'
    }
  }
  return v
}

test('五支柱：5 根支柱、17 个空位、13 项需要新填、4 项派生', () => {
  assert.equal(PILLAR_DEFS.length, 5)
  assert.equal(PILLAR_DEFS.reduce((n, p) => n + p.items.length, 0), 17)
  assert.equal(PILLAR_NEW_KEYS.length, 13)
  assert.equal(PILLAR_DEFS.reduce((n, p) => n + p.items.filter((i) => i.from).length, 0), 4)
})

test('派生项：一句话定位 / 作品类型 / 视角 / 哪里不一样 从已有数据取，不要求重复填', () => {
  const vals = pillarValues(
    { oneLine: '夜班物业能看见报修单', pov: '第三人称限知', different: '故障即怪物' },
    project,
  )
  assert.equal(vals['core.word'], '夜班物业能看见报修单')
  assert.equal(vals['core.type'], '玄幻 · 东方玄幻 · 升级流')
  assert.equal(vals['narr.pov'], '第三人称限知')
  assert.equal(vals['sell.diff'], '故障即怪物')
})

test('派生项优先于手填：老数据里若同时存在，以方向字段为准', () => {
  const vals = pillarValues(
    { oneLine: '新的一句', pillars: { 'core.word': '旧的一句', 'core.theme': '母题' } },
    null,
  )
  assert.equal(vals['core.word'], '新的一句')
  assert.equal(vals['core.theme'], '母题')
})

test('空方向：五支柱全 0%，缺项逐条列出', () => {
  const list = pillarsOf(pillarValues({}, null))
  assert.equal(overallPct(list), 0)
  assert.deepEqual(list.map((p) => p.pct), [0, 0, 0, 0, 0])
  assert.deepEqual(list[0].missing, ['定调一句话', '主题母题', '作品类型', '一句话简介'])
  assert.equal(list[0].filledOf, 4)
})

test('百分比是推导出来的：定调填 3/4 就是 75%', () => {
  const vals = pillarValues({ oneLine: 'a' }, project)
  vals['core.theme'] = 'b'
  vals['core.blurb'] = 'c'
  const core = pillarsOf(vals)[0]
  assert.equal(core.filled, 4, '类型由项目派生，算已填')
  assert.equal(core.pct, 100)
  delete vals['core.theme']
  const core2 = pillarsOf(vals)[0]
  assert.equal(core2.filled, 3)
  assert.equal(core2.pct, 75)
  assert.deepEqual(core2.missing, ['主题母题'])
})

test('卖点清单要 3 行才算：2 行不算、空行不计', () => {
  const vals = full()
  vals['sell.list'] = '只有一行\n\n  '
  assert.equal(pillarsOf(vals).find((p) => p.key === 'selling')!.filled, 2)
  vals['sell.list'] = '一\n二'
  assert.equal(pillarsOf(vals).find((p) => p.key === 'selling')!.filled, 2)
  vals['sell.list'] = '一\n二\n三'
  assert.equal(pillarsOf(vals).find((p) => p.key === 'selling')!.filled, 3)
})

test('门槛：定调必须 4/4，整体 ≥ 60%；两条都满足才算达标', () => {
  const vals = full()
  assert.equal(pillarGate(pillarsOf(vals)).ok, true)

  // 定调缺一项：整体仍很高，但不达标
  delete vals['core.theme']
  const g1 = pillarGate(pillarsOf(vals))
  assert.equal(g1.ok, false)
  assert.match(g1.reasons.join('；'), /定调还缺：主题母题/)

  // 定调齐但整体太低（只填定调）
  const onlyCore = pillarValues({ oneLine: 'a' }, project)
  onlyCore['core.theme'] = 'b'
  onlyCore['core.blurb'] = 'c'
  const g2 = pillarGate(pillarsOf(onlyCore))
  assert.equal(g2.ok, false)
  assert.equal(g2.pct, 20, '只有定调齐：100/5 = 20%')
  assert.ok(g2.pct < PILLAR_GATE_PCT)
})

test('写回只落 13 个新键：派生项不进 pillars，避免和 oneLine/pov 各存一份', () => {
  const saved = toPillars(full())
  assert.equal(Object.keys(saved).length, 13)
  assert.ok(!('core.word' in saved))
  assert.ok(!('narr.pov' in saved))
  assert.ok(!('sell.diff' in saved))
  assert.ok(!('core.type' in saved))
  assert.equal(saved['core.theme'], '填了')
})
