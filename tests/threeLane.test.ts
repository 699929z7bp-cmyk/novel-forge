import test from 'node:test'
import assert from 'node:assert/strict'
import type { ChapterRow, ForeshadowRow, TimelineRow, VolumeRow } from '../src/db/types.ts'
import {
  axisMax,
  axisTicks,
  clip,
  foreshadowOffAxis,
  foreshadowSpans,
  laneHeadline,
  pctOf,
  spanRect,
  timelineOffAxis,
  timelinePins,
  volLedger,
  volumeBands,
  volumesOffAxis,
} from '../src/lib/threeLane.ts'

const vol = (index: number, from: number | null, to: number | null, title = ''): VolumeRow =>
  ({ id: index, projectId: 1, index, title, fromChapter: from, toChapter: to }) as VolumeRow
const tl = (order: number, chapter: number | null, name = `事件${order}`, when = ''): TimelineRow =>
  ({ id: order, projectId: 1, order, chapter, name, when, effect: '' }) as TimelineRow
const fs = (id: number, plant: number | null, plan: number | null, resolved = false, resolvedChapter: number | null = null): ForeshadowRow =>
  ({ id, projectId: 1, plantChapter: plant, planChapter: plan, resolved, resolvedChapter, content: `伏笔${id}` }) as ForeshadowRow
const ch = (index: number): ChapterRow => ({ id: index, projectId: 1, index }) as ChapterRow

test('轴右端取四份数据里的最大章号，全空时兜 1 不除零', () => {
  assert.equal(axisMax({ volumes: [], timeline: [], foreshadows: [], chapters: [] }), 1)
  assert.equal(axisMax({ volumes: [vol(1, 1, 30)], timeline: [], foreshadows: [], chapters: [] }), 30)
  assert.equal(axisMax({ volumes: [vol(1, 1, 30)], timeline: [tl(1, 88)], foreshadows: [], chapters: [] }), 88)
  assert.equal(
    axisMax({ volumes: [], timeline: [], foreshadows: [fs(1, 5, 50)], chapters: [ch(12)] }),
    50,
    '回收章比已有章更大也要认：那是排在前面的计划',
  )
  assert.equal(axisMax({ volumes: [], timeline: [], foreshadows: [fs(1, 5, 5, true, 90)], chapters: [] }), 90)
})

test('章号 1 是轴起点：第一章落 0%，最后一章落 100%', () => {
  assert.equal(pctOf(1, 100), 0)
  assert.equal(pctOf(100, 100), 100)
  assert.equal(pctOf(50, 100), (49 / 99) * 100)
})

test('超出范围的手填章号被夹住，不画到轴外', () => {
  assert.equal(pctOf(0, 50), 0)
  assert.equal(pctOf(-3, 50), 0)
  assert.equal(pctOf(99, 50), 100)
})

test('同一章埋同一章收也要看得见：宽度兜底 0.8%', () => {
  const r = spanRect(20, 20, 200)
  assert.ok(r.width >= 0.8, `宽度 ${r.width} 太细`)
  assert.ok(r.width <= 100)
})

test('卷带只收两端都填了的卷，缺一端的不算', () => {
  const bands = volumeBands([vol(1, 1, 30), vol(2, 31, null), vol(3, null, null)], 100)
  assert.deepEqual(bands.map((b) => b.index), [1])
  assert.equal(volumesOffAxis([vol(1, 1, 30), vol(2, 31, null)]), 1)
})

test('卷带的起止反着填也能摆正', () => {
  const bands = volumeBands([vol(1, 40, 20)], 100)
  assert.equal(bands[0].from, 20)
  assert.equal(bands[0].to, 40)
})

test('年表点按 order 排，披露章回退标倒叙；没挂章的不上轴', () => {
  const pins = timelinePins([tl(1, 5), tl(2, 9), tl(3, 3), tl(4, null)], 100)
  assert.deepEqual(pins.map((p) => p.ch), [5, 9, 3])
  assert.deepEqual(pins.map((p) => p.flashback), [false, false, true], '第三点比前一个更早 = 倒叙')
  assert.equal(timelineOffAxis([tl(1, 5), tl(2, null)]), 1)
})

test('伏笔区间：优先用实际回收章，没有才用计划章', () => {
  const rows = [fs(1, 3, 30), fs(2, 4, 40, true, 25)]
  const spans = foreshadowSpans(rows, 10, 100)
  assert.equal(spans[1].to, 25, '已回收且有实收章时，实收章说了算')
  assert.equal(spans[1].toIsActual, true)
  assert.equal(spans[0].toIsActual, false)
})

test('只记了埋设章、没定回收章的伏笔不画区间（不猜另一端）', () => {
  const rows = [fs(1, 3, null), fs(2, null, 40), fs(3, 5, 60)]
  const spans = foreshadowSpans(rows, 10, 100)
  assert.deepEqual(spans.map((s) => s.id), [3])
  assert.deepEqual(foreshadowOffAxis(rows), { noPlant: 1, noEnd: 1 })
})

test('伏笔三态：过期未收算逾期，回收了算 resolved', () => {
  const rows = [fs(1, 2, 8), fs(2, 3, 20), fs(3, 4, 30, true)]
  const states = foreshadowSpans(rows, 10, 100).map((s) => s.state)
  assert.deepEqual(states, ['late', 'open', 'resolved'])
})

test('每卷一笔账：埋在本卷、排在本卷之后收的算欠账', () => {
  const vol1 = vol(1, 1, 30)
  const input = {
    volumes: [vol1],
    timeline: [tl(1, 12), tl(2, 28), tl(3, 40)],
    foreshadows: [fs(1, 5, 20), fs(2, 8, 60), fs(3, 25, 90), fs(4, 40, 70)],
    chapters: [ch(1)],
  }
  const l = volLedger(input)[0]
  assert.equal(l.setups, 3, '埋设章落在 1–30 的共 3 条')
  assert.equal(l.echoes, 1, '只有 20 章那条在本卷内收')
  assert.equal(l.carried, 2, '8→60、25→90 这两条欠到后面')
  assert.equal(l.pins, 2, '年表 12 / 28 落在本卷，40 不在')
})

test('结论句挑欠账最多的那一卷说，全干净时说对上了', () => {
  const dirty = volLedger({
    volumes: [vol(1, 1, 20), vol(2, 21, 40)],
    timeline: [],
    foreshadows: [fs(1, 22, 60), fs(2, 23, 61)],
    chapters: [],
  })
  assert.equal(laneHeadline(dirty), '卷 2 埋了 2 条，本卷只收 0 条 —— 有 2 条要在后面的卷里收。')
  const clean = volLedger({
    volumes: [vol(1, 1, 20)],
    timeline: [],
    foreshadows: [fs(1, 3, 9), fs(2, 5, 11)],
    chapters: [],
  })
  assert.equal(laneHeadline(clean), '三条线都对上了：共埋 2 条，每条都在本卷内收。')
})

test('一卷都没标章范围时，结论句直接说摆不上轴', () => {
  assert.equal(
    laneHeadline(volLedger({ volumes: [vol(1, null, null)], timeline: [], foreshadows: [], chapters: [] })),
    '卷还没标章范围，三线摆不上轴 —— 先给每卷填起始章 / 结束章。',
  )
})

test('截断标签：压平空白、超长加省略号、空值给空串', () => {
  assert.equal(clip('  灵气  初现 ', 20), '灵气 初现')
  assert.equal(clip('一二三四五六七八九十', 4), '一二三四…')
  assert.equal(clip(null, 4), '')
  assert.equal(clip('   ', 4), '')
})

test('轴刻度只取 10 的整数倍，两端必在（C7）', () => {
  assert.deepEqual(axisTicks(46), [1, 10, 20, 30, 40, 46], '46 章 → 1/10/20/30/40/46，不出现 12、35 这种数')
  assert.deepEqual(axisTicks(120), [1, 30, 60, 90, 120])
  assert.deepEqual(axisTicks(360), [1, 90, 180, 270, 360])
  assert.deepEqual(axisTicks(9), [1, 9], '章数比步长还少时只留两端')
  assert.deepEqual(axisTicks(1), [1])
  assert.deepEqual(axisTicks(0), [], '没有章就不画刻度')
  assert.ok(axisTicks(1000).length <= 6, '刻度数不该超过 6 个，否则数字会挤在一起')
})
