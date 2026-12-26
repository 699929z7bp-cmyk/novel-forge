import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  VOLUME_WORDS,
  chapterRange,
  chapterVolume,
  groupByVolume,
  volumeLint,
  normalizeVolumes,
  overlappingPairs,
  duplicateIndexes,
  missingIndexes,
  danglingRanges,
  volumeSortKey,
  renumberVolumes,
  renumberMap,
  remapVolumeRef,
  plannedVolumeWords,
  volumeWrittenWords,
  volumeProgress,
  sanitizeVolumeRow,
} from '../src/lib/volumes'
import { makeChapter, makeVolume } from './support'

const full = { goal: '目标', conflict: '冲突', climax: '高潮', hook: '钩子' }
const lintOpts = { targetWords: 0, chapterWords: 3000 }

test('chapterRange：合法正整数闭区间通过，其余一律归 null', () => {
  assert.deepEqual(chapterRange({ fromChapter: 1, toChapter: 30 }), { from: 1, to: 30 })
  assert.deepEqual(chapterRange({ fromChapter: 2, toChapter: 2 }), { from: 2, to: 2 })
  assert.equal(chapterRange({ fromChapter: null, toChapter: null }), null)
  assert.equal(chapterRange({ fromChapter: undefined, toChapter: 5 }), null)
  assert.equal(chapterRange({ fromChapter: -1, toChapter: 5 }), null)
  assert.equal(chapterRange({ fromChapter: 0, toChapter: 5 }), null)
  assert.equal(chapterRange({ fromChapter: 1.5, toChapter: 5 }), null)
  assert.equal(chapterRange({ fromChapter: Number('abc'), toChapter: 5 }), null)
  assert.equal(chapterRange({ fromChapter: 30, toChapter: 1 }), null)
})

test('chapterVolume：合法区间认领章，未标 / 非法区间不认领', () => {
  const vols = [
    makeVolume(1, { index: 1, fromChapter: 1, toChapter: 30 }),
    makeVolume(1, { index: 2, fromChapter: 31, toChapter: 60 }),
    makeVolume(1, { index: 3, fromChapter: -3, toChapter: 10 }),
  ]
  assert.equal(chapterVolume(vols, 15)?.index, 1)
  assert.equal(chapterVolume(vols, 40)?.index, 2)
  assert.equal(chapterVolume(vols, 99), undefined)
  // 非法区间的卷三不认领任何章
  assert.equal(chapterVolume(vols, 5)?.index, 1)
})

test('groupByVolume：合法区间分组，非法区间的章落进未分卷', () => {
  const chapters = [1, 2, 30, 31, 60].map((i) => makeChapter(1, { index: i }))
  const vols = [
    makeVolume(1, { index: 1, fromChapter: 1, toChapter: 30 }),
    makeVolume(1, { index: 2, fromChapter: 31, toChapter: 60 }),
    makeVolume(1, { index: 3, fromChapter: -2, toChapter: 5 }),
  ]
  const groups = groupByVolume(chapters, vols)
  assert.equal(groups.length, 2)
  const [g1, g2] = groups
  assert.equal(g1.volume?.index, 1)
  assert.deepEqual(g1.chapters.map((c) => c.index), [1, 2, 30])
  assert.equal(g2.volume?.index, 2)
  assert.deepEqual(g2.chapters.map((c) => c.index), [31, 60])
})

test('volumeLint：空卷不出任何问题', () => {
  assert.deepEqual(volumeLint([], [], { targetWords: 1_000_000, chapterWords: 3000 }), [])
})

test('volumeLint：一卷都没标区间时，不产生区间/字量假阳性', () => {
  const vols = [
    makeVolume(1, { index: 1, ...full }),
    makeVolume(1, { index: 2, ...full }),
  ]
  const issues = volumeLint(vols, [], { targetWords: 1_000_000, chapterWords: 3000 })
  const keys = issues.map((i) => i.key)
  assert.ok(!keys.some((k) => k.startsWith('overlap-')))
  assert.ok(!keys.some((k) => k.startsWith('gap-')))
  assert.ok(!keys.includes('words-odd'))
  assert.ok(!keys.includes('tail-gap'))
  // 四件事写全了，也不该报 four-thin
  assert.ok(!keys.includes('four-thin'))
})

test('volumeLint：反向区间报红 reverse', () => {
  const vols = [makeVolume(1, { index: 1, ...full, fromChapter: 30, toChapter: 1 })]
  const issues = volumeLint(vols, [], { targetWords: 0, chapterWords: 3000 })
  const red = issues.filter((i) => i.level === 'red').map((i) => i.key)
  assert.ok(red.includes('reverse-1'))
})

test('volumeLint：负数 / 小数 / 非数字区间报红 bad-range', () => {
  const cases: Array<[string, number, number]> = [
    ['负数', -3, 10],
    ['小数', 1.5, 10],
    ['零', 0, 10],
  ]
  for (const [label, from, to] of cases) {
    const vols = [makeVolume(1, { index: 1, ...full, fromChapter: from, toChapter: to })]
    const issues = volumeLint(vols, [], { targetWords: 0, chapterWords: 3000 })
    assert.ok(issues.some((i) => i.level === 'red' && i.key === 'bad-range-1'), label)
  }
})

test('volumeLint：两卷区间重叠报红 overlap', () => {
  const vols = [
    makeVolume(1, { index: 1, ...full, fromChapter: 1, toChapter: 30 }),
    makeVolume(1, { index: 2, ...full, fromChapter: 20, toChapter: 50 }),
  ]
  const issues = volumeLint(vols, [], { targetWords: 0, chapterWords: 3000 })
  assert.ok(issues.some((i) => i.level === 'red' && i.key.startsWith('overlap-')))
})

test('volumeLint：中间空档报黄 gap', () => {
  const vols = [
    makeVolume(1, { index: 1, ...full, fromChapter: 1, toChapter: 10 }),
    makeVolume(1, { index: 2, ...full, fromChapter: 20, toChapter: 30 }),
  ]
  const issues = volumeLint(vols, [], { targetWords: 0, chapterWords: 3000 })
  assert.ok(issues.some((i) => i.level === 'yellow' && i.key.startsWith('gap-')))
})

test('volumeLint：四件事写全、区间合法且衔接，不报结构问题', () => {
  const chapters = Array.from({ length: 60 }, (_, i) => makeChapter(1, { index: i + 1 }))
  const vols = [
    makeVolume(1, { index: 1, ...full, fromChapter: 1, toChapter: 30 }),
    makeVolume(1, { index: 2, ...full, fromChapter: 31, toChapter: 60 }),
  ]
  const issues = volumeLint(vols, chapters, { targetWords: 0, chapterWords: 3000 })
  const keys = issues.map((i) => i.key)
  for (const k of ['overlap-1-2', 'gap-10-20', 'tail-gap', 'four-thin', 'words-odd']) {
    assert.ok(!keys.includes(k), `不应出现 ${k}`)
  }
  assert.equal(issues.length, 0)
})

test('normalizeVolumes：区间分类口径与 chapterRange 一致', () => {
  const norm = normalizeVolumes([
    makeVolume(1, { index: 1, fromChapter: 1, toChapter: 30 }),
    makeVolume(1, { index: 2, fromChapter: 31 }),
    makeVolume(1, { index: 3, fromChapter: 0, toChapter: 5 }),
    makeVolume(1, { index: 4, fromChapter: 30, toChapter: 1 }),
  ])
  assert.equal(norm[0].reason, 'ok')
  assert.deepEqual(norm[0].range, { from: 1, to: 30 })
  assert.equal(norm[1].reason, 'partial')
  assert.equal(norm[2].reason, 'bad')
  assert.equal(norm[3].reason, 'reverse')
})

test('overlappingPairs：首尾相接不算重叠，交叉才算', () => {
  const norm = normalizeVolumes([
    makeVolume(1, { index: 1, fromChapter: 1, toChapter: 30 }),
    makeVolume(1, { index: 2, fromChapter: 31, toChapter: 60 }),
    makeVolume(1, { index: 3, fromChapter: 50, toChapter: 80 }),
  ])
  const pairs = overlappingPairs(norm)
  assert.equal(pairs.length, 1)
  assert.equal(pairs[0][0].volume.index, 2)
  assert.equal(pairs[0][1].volume.index, 3)
})

test('duplicateIndexes：卷号重复分组', () => {
  const vols = [
    makeVolume(1, { index: 1 }),
    makeVolume(1, { index: 1 }),
    makeVolume(1, { index: 2 }),
  ]
  const dup = duplicateIndexes(vols)
  assert.equal(dup.length, 1)
  assert.equal(dup[0].length, 2)
})

test('missingIndexes：卷号跳号列出空缺', () => {
  assert.deepEqual(missingIndexes([makeVolume(1, { index: 1 }), makeVolume(1, { index: 3 })]), [2])
  assert.deepEqual(missingIndexes([makeVolume(1, { index: 1 }), makeVolume(1, { index: 2 })]), [])
  assert.deepEqual(missingIndexes([]), [])
})

test('danglingRanges：区间尾超出已建章才悬空', () => {
  const norm = normalizeVolumes([
    makeVolume(1, { index: 1, fromChapter: 1, toChapter: 30 }),
    makeVolume(1, { index: 2, fromChapter: 31, toChapter: 60 }),
  ])
  assert.equal(danglingRanges(norm, 30).length, 1)
  assert.equal(danglingRanges(norm, 60).length, 0)
})

test('volumeLint：重复卷号报红 dup-index', () => {
  const vols = [
    makeVolume(1, { index: 1, ...full, fromChapter: 1, toChapter: 30 }),
    makeVolume(1, { index: 1, ...full, fromChapter: 31, toChapter: 60 }),
  ]
  const issues = volumeLint(vols, [], { targetWords: 0, chapterWords: 3000 })
  assert.ok(issues.some((i) => i.level === 'red' && i.key === 'dup-index-1'))
})

test('volumeLint：卷号跳号报黄 index-gap', () => {
  const vols = [
    makeVolume(1, { index: 1, ...full, fromChapter: 1, toChapter: 30 }),
    makeVolume(1, { index: 3, ...full, fromChapter: 31, toChapter: 60 }),
  ]
  const issues = volumeLint(vols, [], { targetWords: 0, chapterWords: 3000 })
  assert.ok(issues.some((i) => i.level === 'yellow' && i.key === 'index-gap'))
})

test('volumeLint：区间悬空到未建章报黄 dangling', () => {
  const chapters = Array.from({ length: 30 }, (_, i) => makeChapter(1, { index: i + 1 }))
  const vols = [makeVolume(1, { index: 1, ...full, fromChapter: 1, toChapter: 60 })]
  const issues = volumeLint(vols, chapters, { targetWords: 0, chapterWords: 3000 })
  assert.ok(issues.some((i) => i.level === 'yellow' && i.key === 'dangling-1'))
})

test('volumeSortKey：有 order 用 order，旧数据缺省回退 index', () => {
  assert.equal(volumeSortKey({ index: 3, order: 1 }), 1)
  assert.equal(volumeSortKey({ index: 2 }), 2)
})

test('renumberVolumes：按展示序重置 index / order 为 1..n，消除空洞', () => {
  const vols = [
    makeVolume(1, { id: 1, index: 3, order: 3 }),
    makeVolume(1, { id: 2, index: 1, order: 1 }),
    makeVolume(1, { id: 3, index: 2, order: 2 }),
  ]
  assert.deepEqual(renumberVolumes(vols), [
    { id: 2, index: 1, order: 1 },
    { id: 3, index: 2, order: 2 },
    { id: 1, index: 3, order: 3 },
  ])
})

test('renumberMap：只收真变了卷号，已对位的不进表', () => {
  const map = renumberMap([
    makeVolume(1, { id: 1, index: 1, order: 1 }),
    makeVolume(1, { id: 2, index: 3, order: 3 }),
    makeVolume(1, { id: 3, index: 5, order: 5 }),
  ])
  assert.deepEqual(
    [...map.entries()].sort((a, b) => a[0] - b[0]),
    [
      [3, 2],
      [5, 3],
    ],
  )
  assert.equal(renumberMap([makeVolume(1, { id: 1, index: 1, order: 1 })]).size, 0)
})

test('remapVolumeRef：空值原样，表里没有的也原样', () => {
  const map = new Map([[3, 2]])
  assert.equal(remapVolumeRef(null, map), null)
  assert.equal(remapVolumeRef(undefined, map), undefined)
  assert.equal(remapVolumeRef(3, map), 2)
  assert.equal(remapVolumeRef(9, map), 9)
})

test('plannedVolumeWords：区间章数 × 章均字数，章均 0 走兜底，无区间为 0', () => {
  const v = makeVolume(1, { fromChapter: 1, toChapter: 30 })
  assert.equal(plannedVolumeWords(v, 3000), 30 * 3000)
  assert.equal(plannedVolumeWords(v, 0), 30 * VOLUME_WORDS.fallbackChapterWords)
  assert.equal(plannedVolumeWords(makeVolume(1, {}), 3000), 0)
})

test('volumeWrittenWords：只合计区间内章的正文字数', () => {
  const chapters = [
    makeChapter(1, { index: 1, content: '你好世界' }),
    makeChapter(1, { index: 2, content: '  空 格  ' }),
    makeChapter(1, { index: 31, content: '区间外不计' }),
  ]
  const v = makeVolume(1, { fromChapter: 1, toChapter: 30 })
  assert.equal(volumeWrittenWords(v, chapters), 6)
})

test('volumeProgress：完成度按已写/规划，规划为 0 记 0', () => {
  const chapters = [makeChapter(1, { index: 1, content: '一二三四五六' })]
  const v = makeVolume(1, { fromChapter: 1, toChapter: 2 })
  const p = volumeProgress(v, chapters, 3000)
  assert.equal(p.written, 6)
  assert.equal(p.planned, 6000)
  assert.equal(p.pct, 0)
  const p2 = volumeProgress(makeVolume(1, {}), chapters, 3000)
  assert.equal(p2.planned, 0)
  assert.equal(p2.pct, 0)
})

test('volumeLint：细纲写到末卷之外报黄 tail-gap', () => {
  const chapters = Array.from({ length: 60 }, (_, i) => makeChapter(1, { index: i + 1 }))
  const vols = [makeVolume(1, { index: 1, ...full, fromChapter: 1, toChapter: 30 })]
  const issues = volumeLint(vols, chapters, { targetWords: 0, chapterWords: 3000 })
  assert.ok(issues.some((i) => i.level === 'yellow' && i.key === 'tail-gap'))
})

test('volumeLint：四件事缺项报黄 four-thin', () => {
  const vols = [
    makeVolume(1, { index: 1, goal: '目标', conflict: '冲突' }),
    makeVolume(1, { index: 2, ...full }),
  ]
  const issues = volumeLint(vols, [], { targetWords: 0, chapterWords: 3000 })
  assert.ok(issues.some((i) => i.level === 'yellow' && i.key === 'four-thin'))
})

test('volumeLint：单卷过薄 / 过厚报黄 words-odd', () => {
  // 薄：10 章 × 3000 = 3 万字 < 8 万下限
  const thin = [makeVolume(1, { index: 1, ...full, fromChapter: 1, toChapter: 10 })]
  assert.ok(volumeLint(thin, [], { targetWords: 0, chapterWords: 3000 }).some((i) => i.key === 'words-odd'))
  // 厚：200 章 × 3000 = 60 万字 > 40 万上限
  const thick = [makeVolume(1, { index: 1, ...full, fromChapter: 1, toChapter: 200 })]
  assert.ok(volumeLint(thick, [], { targetWords: 0, chapterWords: 3000 }).some((i) => i.key === 'words-odd'))
})

test('volumeLint：薄 / 厚区间可被写作偏好覆写', () => {
  // 10 章 × 3000 = 3 万字；默认薄底 8 万判薄，放宽到 1 万后不报
  const thin = [makeVolume(1, { index: 1, ...full, fromChapter: 1, toChapter: 10 })]
  assert.ok(
    !volumeLint(thin, [], { targetWords: 0, chapterWords: 3000, volMin: 10000, volMax: 1_000_000 }).some(
      (i) => i.key === 'words-odd',
    ),
  )
  // 30 章 × 3000 = 9 万字；默认厚顶 40 万不报，收紧到 8 万后判厚
  const mid = [makeVolume(1, { index: 1, ...full, fromChapter: 1, toChapter: 30 })]
  assert.ok(
    volumeLint(mid, [], { targetWords: 0, chapterWords: 3000, volMin: 10000, volMax: 80000 }).some(
      (i) => i.key === 'words-odd',
    ),
  )
})

test('volumeLint：卷章节时间超出故事跨度报黄 story-day', () => {
  const v = makeVolume(1, { index: 1, ...full, fromChapter: 1, toChapter: 10, storyDayFrom: 1, storyDayTo: 10 })
  const chapters = [
    makeChapter(1, { index: 1, storyDay: 3 }),
    makeChapter(1, { index: 5, storyDay: 15 }),
  ]
  const issues = volumeLint([v], chapters, { targetWords: 0, chapterWords: 3000 })
  assert.ok(issues.some((i) => i.key === 'story-day-1'))
})

test('volumeLint：章节时间落在跨度内不报 story-day', () => {
  const v = makeVolume(1, { index: 1, ...full, fromChapter: 1, toChapter: 10, storyDayFrom: 1, storyDayTo: 10 })
  const chapters = [makeChapter(1, { index: 5, storyDay: 6 })]
  const issues = volumeLint([v], chapters, { targetWords: 0, chapterWords: 3000 })
  assert.ok(!issues.some((i) => i.key.startsWith('story-day')))
})

test('volumeLint：卷故事起止写反报黄 story-reverse', () => {
  const v = makeVolume(1, { index: 1, ...full, fromChapter: 1, toChapter: 10, storyDayFrom: 10, storyDayTo: 1 })
  const issues = volumeLint([v], [], { targetWords: 0, chapterWords: 3000 })
  assert.ok(issues.some((i) => i.key === 'story-reverse-1'))
})

test('volumeLint：卷故事时间只填一端不参与比对', () => {
  const v = makeVolume(1, { index: 1, ...full, fromChapter: 1, toChapter: 10, storyDayFrom: 1 })
  const chapters = [makeChapter(1, { index: 5, storyDay: 99 })]
  const issues = volumeLint([v], chapters, { targetWords: 0, chapterWords: 3000 })
  assert.ok(!issues.some((i) => i.key.startsWith('story-')))
})

test('volumeLint：分卷合计偏离目标超阈值报黄 total-off', () => {
  // 两卷各 30 章 = 18 万字，目标 100 万，偏离 82% > 30%
  const vols = [
    makeVolume(1, { index: 1, ...full, fromChapter: 1, toChapter: 30 }),
    makeVolume(1, { index: 2, ...full, fromChapter: 31, toChapter: 60 }),
  ]
  const issues = volumeLint(vols, [], { targetWords: 1_000_000, chapterWords: 3000 })
  assert.ok(issues.some((i) => i.level === 'yellow' && i.key === 'total-off'))
})

test('sanitizeVolumeRow：空对象补安全默认，不崩', () => {
  const v = sanitizeVolumeRow({})
  assert.equal(v.index, 1)
  assert.equal(v.title, '')
  assert.equal(v.goal, '')
  assert.equal(v.characterIds.length, 0)
  assert.equal(v.tags.length, 0)
  assert.equal(v.fromChapter, null)
  assert.equal(v.toChapter, null)
  assert.equal(v.status, '规划中')
  assert.equal(v.storyDayFrom, null)
  assert.equal(v.storyDayTo, null)
})

test('sanitizeVolumeRow：类型异常的脏值回空 / null，不写脏值', () => {
  const v = sanitizeVolumeRow({
    index: 'x',
    title: 123,
    fromChapter: 'abc',
    toChapter: 2.5,
    characterIds: 'not-an-array',
    tags: 123,
    sideLines: null,
    storyDayFrom: NaN,
  })
  assert.equal(v.index, 1)
  assert.equal(v.title, '')
  assert.equal(v.fromChapter, null)
  assert.equal(v.toChapter, null)
  assert.deepEqual(v.characterIds, [])
  assert.deepEqual(v.tags, [])
  assert.equal(v.storyDayFrom, null)
})

test('sanitizeVolumeRow：合法记录字段原样保留', () => {
  const raw = {
    id: 7,
    gid: 'gid-7',
    projectId: 3,
    index: 2,
    order: 4,
    title: '临江卷',
    goal: '目标',
    conflict: '冲突',
    climax: '高潮',
    hook: '钩子',
    fromChapter: 31,
    toChapter: 60,
    characterIds: [1, 2],
    sideLines: '支线',
    status: '连载中',
    tags: ['升级'],
    note: '备注',
    storyDayFrom: 5,
    storyDayTo: 12,
    createdAt: 1000,
    updatedAt: 2000,
  }
  const v = sanitizeVolumeRow(raw)
  assert.equal(v.id, 7)
  assert.equal(v.gid, 'gid-7')
  assert.equal(v.index, 2)
  assert.equal(v.order, 4)
  assert.equal(v.title, '临江卷')
  assert.deepEqual(v.characterIds, [1, 2])
  assert.deepEqual(v.tags, ['升级'])
  assert.deepEqual([v.fromChapter, v.toChapter], [31, 60])
  assert.equal(v.status, '连载中')
  assert.deepEqual([v.storyDayFrom, v.storyDayTo], [5, 12])
})

test('volumeLint：只填一端报 partial，零章有区间报 no-chapters，补齐后消失', () => {
  const partial = volumeLint(
    [makeVolume(1, { index: 1, ...full, fromChapter: 1, toChapter: null })],
    [],
    lintOpts,
  )
  assert.ok(partial.some((i) => i.key === 'partial-1'))
  assert.ok(!partial.some((i) => i.key === 'no-chapters'))

  const ranged = makeVolume(1, { index: 1, ...full, fromChapter: 1, toChapter: 30 })
  const noCh = volumeLint([ranged], [], lintOpts)
  assert.ok(noCh.some((i) => i.key === 'no-chapters'))
  const withCh = volumeLint([ranged], [makeChapter(1, { index: 1 })], lintOpts)
  assert.ok(!withCh.some((i) => i.key === 'no-chapters'))
})

test('volumeLint：故事天 < 1 报黄；读取侧把负数 / 小数故事天归 null', () => {
  const bad = makeVolume(1, {
    index: 1,
    ...full,
    fromChapter: 1,
    toChapter: 10,
    storyDayFrom: -3,
    storyDayTo: 12,
  })
  const issues = volumeLint([bad], [makeChapter(1, { index: 1, storyDay: 1 })], lintOpts)
  assert.ok(issues.some((i) => i.key === 'story-day-invalid-1'))

  const clean = sanitizeVolumeRow({ ...bad, storyDayFrom: -3, storyDayTo: 1.5 })
  assert.equal(clean.storyDayFrom, null)
  assert.equal(clean.storyDayTo, null)
})
