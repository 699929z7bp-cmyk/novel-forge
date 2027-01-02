import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { getStageStatuses } from '../src/lib/stageStatus'
import { topicStatus } from '../src/lib/topic'
import { makeVolume } from './support'
import type { ChapterRow, Project, VolumeRow } from '../src/db/types'

const base = {
  project: undefined as Project | undefined,
  chapters: [] as ChapterRow[],
  characterCount: 0,
  volumes: [] as VolumeRow[],
  dirDone: 0,
  dirTotal: 0,
  opsDays: 0,
  retentionCount: 0,
  foreshadowCount: 0,
  settingFilled: 0,
}

const byTo = (statuses: ReturnType<typeof getStageStatuses>) =>
  Object.fromEntries(statuses.map((s) => [s.to, s]))

test('选题：内容字段动过算起步，体检全过才算完成', () => {
  const onlyTopic = { ...base, project: { pitch: '', topicLine: '少年逆袭' } as Project }
  const a = byTo(getStageStatuses(onlyTopic))
  assert.equal(a['/setup'].started, true)
  assert.equal(a['/setup'].done, false)

  // 只有卖点和梗概、没有大类/子类/标签/频道：起步，但不再算完成
  const both = { ...base, project: { pitch: '卖点', topicLine: '少年逆袭' } as Project }
  const b = byTo(getStageStatuses(both))
  assert.equal(b['/setup'].started, true)
  assert.equal(b['/setup'].done, false)

  // 与选题页体检同一套口径：8 项全过才完成
  const full = {
    ...base,
    project: {
      genreGroup: '玄幻',
      subGenres: ['东方玄幻'],
      tags: ['系统', '重生', '穿越'],
      channel: '男频免费',
      pitch: '落魄少年靠一口破钟翻身，每次敲钟都能回到前一天',
      topicLine: '少年逆袭',
      targetWords: 600000,
      chapterWords: 2000,
      dailyWords: 6000,
    } as Project,
  }
  const c = byTo(getStageStatuses(full))
  assert.equal(c['/setup'].started, true)
  assert.equal(c['/setup'].done, true)
})

test('方向：填满但有红线时不算完成，和方向页同一个定义', () => {
  const clean = byTo(getStageStatuses({ ...base, dirDone: 10, dirTotal: 10 }))
  assert.equal(clean['/direction'].done, true)
  assert.equal(clean['/direction'].started, true)

  const red = byTo(getStageStatuses({ ...base, dirDone: 10, dirTotal: 10, dirBlocking: 1 }))
  assert.equal(red['/direction'].done, false)
  assert.equal(red['/direction'].started, true)
  assert.match(red['/direction'].val, /1 处红线/)
})

test('设定：填了栏就算起步，满 5 类才算完成', () => {
  const empty = byTo(getStageStatuses({ ...base, settingFilled: 0 }))
  assert.equal(empty['/setting'].started, false)
  assert.equal(empty['/setting'].done, false)

  const some = byTo(getStageStatuses({ ...base, settingFilled: 3 }))
  assert.equal(some['/setting'].started, true)
  assert.equal(some['/setting'].done, false)

  const full = byTo(getStageStatuses({ ...base, settingFilled: 6 }))
  assert.equal(full['/setting'].started, true)
  assert.equal(full['/setting'].done, true)
})

test('大纲：完成口径与 outlineStatus 同源，建空卷不算完成', () => {
  const empty = byTo(getStageStatuses(base))
  assert.equal(empty['/outline'].started, false)
  assert.equal(empty['/outline'].done, false)

  const vols: VolumeRow[] = [
    makeVolume(1, { index: 1, goal: '目标', conflict: '冲突', climax: '高潮', hook: '钩子', fromChapter: 1, toChapter: 30 }),
  ]
  const full = byTo(getStageStatuses({ ...base, volumes: vols }))
  assert.equal(full['/outline'].started, true)
  assert.equal(full['/outline'].done, true)

  // 只建空壳卷：起步但未完成
  const shell = byTo(getStageStatuses({ ...base, volumes: [makeVolume(1, { index: 1 })] }))
  assert.equal(shell['/outline'].started, true)
  assert.equal(shell['/outline'].done, false)
})

test('正文：有正文章算起步；细纲章数和有正文章数相等才算完成', () => {
  const chapters = [
    { projectId: 1, index: 1, content: '第一章正文' },
    { projectId: 1, index: 2, content: '' },
  ] as ChapterRow[]

  const partial = byTo(getStageStatuses({ ...base, chapters }))
  assert.equal(partial['/manuscript'].started, true)
  assert.equal(partial['/manuscript'].done, false)

  const all = byTo(getStageStatuses({ ...base, chapters: chapters.map((c) => ({ ...c, content: '有字' })) }))
  assert.equal(all['/manuscript'].started, true)
  assert.equal(all['/manuscript'].done, true)
})

test('红线贯通：卷矛盾 / 细纲红警让侧栏与总览都不标完成', () => {
  const vols: VolumeRow[] = [
    makeVolume(1, { index: 1, goal: '目标', conflict: '冲突', climax: '高潮', hook: '钩子', fromChapter: 1, toChapter: 30 }),
  ]
  const outlineClean = byTo(getStageStatuses({ ...base, volumes: vols }))
  assert.equal(outlineClean['/outline'].done, true)
  const outlineRed = byTo(getStageStatuses({ ...base, volumes: vols, volumeBlocking: 1 }))
  assert.equal(outlineRed['/outline'].done, false)
  assert.equal(outlineRed['/outline'].started, true)

  const chapters = [
    {
      projectId: 1, index: 1, title: '第一章', goal: '目标', conflict: '冲突',
      hookType: '危机', pleasureType: '打脸', characterIds: [1], status: 'done', content: '',
    } as ChapterRow,
  ]
  const chapterClean = byTo(getStageStatuses({ ...base, chapters }))
  assert.equal(chapterClean['/chapters'].done, true)
  const chapterRed = byTo(getStageStatuses({ ...base, chapters, chapterBlocking: 1 }))
  assert.equal(chapterRed['/chapters'].done, false)
  assert.equal(chapterRed['/chapters'].started, true)
})

test('运营：台账天数或追读记录任一存在，即视为起步并完成；都为空才未起步', () => {
  const none = byTo(getStageStatuses(base))
  assert.equal(none['/ops'].started, false)
  assert.equal(none['/ops'].done, false)

  const ops = byTo(getStageStatuses({ ...base, opsDays: 3 }))
  assert.equal(ops['/ops'].started, true)
  assert.equal(ops['/ops'].done, true)

  const retention = byTo(getStageStatuses({ ...base, retentionCount: 2 }))
  assert.equal(retention['/ops'].started, true)
  assert.equal(retention['/ops'].done, true)
})

test('修订：占位阶段不产生圆点，也不标完成', () => {
  const r = byTo(getStageStatuses(base))['/revision']
  assert.equal(r.started, false)
  assert.equal(r.done, false)
})

test('固定输出阶段，顺序与 STAGES 一致（验证为可选调研，不占必经序列）', () => {
  const statuses = getStageStatuses(base)
  assert.equal(statuses.length, 8)
  assert.deepEqual(
    statuses.map((s) => s.to),
    ['/setup', '/direction', '/setting', '/outline', '/chapters', '/manuscript', '/ops', '/revision'],
  )
})

test('选题：新书未设目标时体检 0 分，默认节奏不顶数', () => {
  const t = topicStatus({ targetWords: 0, chapterWords: 2000, dailyWords: 6000 } as Project)
  assert.equal(t.passed, 0)
  assert.equal(t.total, 7)
  assert.equal(t.level, 'empty')
})
test('选题：短篇的日更仍是必填（产品决定保留）', () => {
  const short = {
    genreGroup: '悬疑',
    subGenres: ['规则怪谈'],
    tags: ['系统', '重生', '穿越'],
    channel: '短篇',
    pitch: '一个只能看见未来二十四小时报修单的夜班物业，在整栋怪谈楼里求生',
    targetWords: 30000,
    chapterWords: 2000,
    dailyWords: 0,
  } as Project
  const noDaily = topicStatus(short)
  assert.equal(noDaily.total, 7)
  assert.equal(noDaily.checks.find((c) => c.key === 'length')?.ok, false)
  assert.equal(noDaily.passed, 6)

  const withDaily = topicStatus({ ...short, dailyWords: 3000 })
  assert.equal(withDaily.checks.find((c) => c.key === 'length')?.ok, true)
  assert.equal(withDaily.passed, 7)
})
test('选题：体检全过但市场准入没过，不算完成，并把证据缺口写在 val 上', () => {
  const full = {
    ...base,
    project: {
      genreGroup: '玄幻',
      subGenres: ['东方玄幻'],
      tags: ['系统', '重生', '穿越'],
      channel: '男频免费',
      pitch: '落魄少年靠一口破钟翻身，每次敲钟都能回到前一天',
      topicLine: '少年逆袭',
      targetWords: 600000,
      chapterWords: 2000,
      dailyWords: 6000,
    } as Project,
  }
  // 不传 topicGate：这一层不参与判定，保持旧调用（侧栏等）不变
  assert.equal(byTo(getStageStatuses(full))['/setup'].done, true)

  /* val 现在是合成数（表单 7 + 证据 4）：7 项表单 + 3 项证据 = 10/11，
     与选题页的环、收口条是同一个数，读的人不用自己做加法 */
  const gated = byTo(getStageStatuses({ ...full, topicGate: { ok: false, done: 3, total: 4 } }))
  assert.equal(gated['/setup'].done, false)
  assert.equal(gated['/setup'].started, true)
  assert.equal(gated['/setup'].val, '10/11')

  const passed = byTo(getStageStatuses({ ...full, topicGate: { ok: true, done: 4, total: 4 } }))
  assert.equal(passed['/setup'].done, true)
  assert.match(passed['/setup'].val, /玄幻/)

  // 体检自己就没过时，准入过没过都不算完成
  const half = { ...base, project: { genreGroup: '玄幻' } as Project }
  assert.equal(byTo(getStageStatuses({ ...half, topicGate: { ok: true, done: 4, total: 4 } }))['/setup'].done, false)
})
test('选题体检：单章还是兜底 2000 时，标注「默认值」而不冒充人选过（P3-6）', () => {
  const filled: Partial<Project> = {
    genreGroup: '悬疑、推理、冒险类',
    subGenres: ['悬疑'],
    tags: ['规则怪谈', '职场', '单元剧'],
    channel: '男频',
    pitch: '被业主投诉到想辞职的夜班物业，困在整栋楼变成怪谈的公寓里。',
    targetWords: 1200000,
    chapterWords: 2000,
    dailyWords: 6000,
  }
  const len = (p: Partial<Project>) => topicStatus(p).checks.find((c) => c.key === 'length')!
  const d = len(filled)
  assert.equal(d.defaulted, true)
  assert.ok(/默认/.test(d.label), d.label)
  // 数字仍算「凑齐」（不然刻意用 2000 的作者永远过不了①），只是把来路说出来
  assert.equal(d.ok, true)
  // 作者自己改过就不再标默认
  const own = len({ ...filled, chapterWords: 2500 })
  assert.equal(own.defaulted, false)
  assert.equal(own.label, '单章字数 / 日更已填')
})