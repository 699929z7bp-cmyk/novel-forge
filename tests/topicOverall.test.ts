import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { RISK_KEYS, emptyBoard, emptyScan, topicGate, topicOverall } from '../src/lib/topicBoard'
import { projectStage } from '../src/lib/pipeline'
import { getStageStatuses } from '../src/lib/stageStatus'
import { topicStatus } from '../src/lib/topic'
import type { Project } from '../src/db/types'

/**
 * ①「做完了没有」只能有一个答案：表单 7 项 + 证据 4 项 = 11。
 * 这一组测试钉住四件事：
 * 1) 两层合成后的数（四象限都要对）；
 * 2) 表单全绿、证据没齐时，项目库主按钮不许把书推到②；
 * 3) 总览九阶段收的是同一个数，val 直接显示 9/11 这种合成数；
 * 4) 没传证据层的老调用（侧栏圆点等）行为不变，不被误判成未完成。
 */

const board = (scans: number, risks: number) => ({
  ...emptyBoard(1),
  scans: Array.from({ length: scans }, (_, i) => ({ ...emptyScan(), book: `书${i}` })),
  risks: RISK_KEYS.slice(0, risks),
})

/** 表单 7 项全过：频道用「男频」（没有单章上限，checks 正好 7 项） */
const formReady = {
  id: 1,
  title: '测试书',
  genreGroup: '幻想类',
  subGenres: ['玄幻'],
  tags: ['群像', '成长', '无敌流'],
  channel: '男频',
  platform: '番茄',
  pitch: '一个只会修屋顶的老匠人被迫替神明补天，补一次掉一岁，他要在老死之前把那道缝彻底焊上。',
  targetWords: 1500000,
  chapterWords: 2600,
  dailyWords: 6000,
} as unknown as Project

/** 表单只填了题材池：1 项过 */
const formEmpty = { id: 1, title: '测试书', genreGroup: '幻想类' } as unknown as Project

const fullEvidence = { benchmarkCount: 2, pitchLen: 60 }
const bareEvidence = { benchmarkCount: 0, pitchLen: 0 }

test('合成口径：表单 7 + 证据 4 = 11，四象限同真同假', () => {
  // 1) 都齐
  const ok = topicOverall(formReady, board(3, 1), fullEvidence)
  assert.equal(ok.total, 11)
  assert.equal(ok.passed, 11)
  assert.equal(ok.ok, true)
  assert.equal(ok.form.total, 7, '表单层仍然是 7 项')
  assert.equal(ok.gate.total, 4, '证据层仍然是 4 项')

  // 2) 表单齐、证据缺（本书最容易被误判成「已完成」的那一档）
  const onlyForm = topicOverall(formReady, board(0, 1), bareEvidence)
  assert.equal(onlyForm.passed, 8, '7 项表单 + 1 项避雷')
  assert.equal(onlyForm.total, 11)
  assert.equal(onlyForm.ok, false)
  assert.equal(onlyForm.form.level, 'ready')

  // 3) 证据齐、表单缺
  const onlyEvidence = topicOverall(formEmpty, board(3, 1), fullEvidence)
  assert.equal(onlyEvidence.passed, 5, '1 项表单 + 4 项证据')
  assert.equal(onlyEvidence.ok, false)

  // 4) 都缺
  const none = topicOverall(formEmpty, board(0, 0), bareEvidence)
  assert.equal(none.passed, 1, '只有题材池那 1 项')
  assert.equal(none.ok, false)
})

test('合成口径不改变两层各自的判定：topicGate 与 topicStatus 仍是原值', () => {
  const o = topicOverall(formReady, board(3, 1), fullEvidence)
  assert.deepEqual(o.gate, topicGate(board(3, 1), fullEvidence))
  assert.deepEqual(o.form, topicStatus(formReady))
})

test('项目库主按钮：表单全绿但证据没齐，仍留在①，并把缺几项说出来', () => {
  const stage = projectStage({
    project: formReady,
    chapters: [],
    settingFilled: 0,
    volumes: [],
    dirDone: 0,
    dirTotal: 1,
    opsDays: 0,
    topicGate: { ok: false, done: 1, total: 4 },
  })
  assert.equal(stage.n, '①')
  assert.equal(stage.to, '/setup')
  assert.equal(stage.cta, '证据 1/4 · 去补')

  // 证据齐了才放行到②
  const next = projectStage({
    project: formReady,
    chapters: [],
    settingFilled: 0,
    volumes: [],
    dirDone: 0,
    dirTotal: 1,
    opsDays: 0,
    topicGate: { ok: true, done: 4, total: 4 },
  })
  assert.equal(next.n, '②')
})

test('项目库主按钮：不传证据层的老调用不受影响', () => {
  const stage = projectStage({
    project: formReady,
    chapters: [],
    settingFilled: 0,
    volumes: [],
    dirDone: 0,
    dirTotal: 1,
    opsDays: 0,
  })
  assert.equal(stage.n, '②', '没有选题板的老书不该被永远卡在①')
})

test('分母固定：切频道不加项，7 + 4 恒 11', () => {
  const ev = { benchmarkCount: 2, pitchLen: 60 }
  for (const channel of ['男频', '轻小说', '少儿 / 青少年文学（少年向）']) {
    const p = { ...formReady, channel } as unknown as Project
    assert.equal(topicStatus(p).total, 7, `${channel} 的体检项应当是 7 项，不因频道多加一项`)
    assert.equal(topicOverall(p, board(3, 1), ev).total, 11, `${channel} 的合成分母应当恒为 11`)
  }

  // 单章超上限：判不过，但项数不变（以前是第 8 项，切频道分母 11→12）
  const light = { ...formReady, channel: '轻小说', chapterWords: 5000 } as unknown as Project
  const s = topicStatus(light)
  assert.equal(s.total, 7, '超上限不该把分母撑成 8')
  const lenItem = s.checks.find((c) => c.key === 'length')!
  assert.equal(lenItem.ok, false, '轻小说单章 5000 超过 3000，length 应当判不过')
  assert.match(lenItem.label, /超过本频道上限 3000 字/, '上限要写在 length 的文案里，不能只在红字里说')
  assert.equal(topicOverall(light, board(3, 1), ev).total, 11)

  // 没超限时把上限当参考值说出来，作者才知道红线在哪
  const lightOk = { ...formReady, channel: '轻小说', chapterWords: 2600 } as unknown as Project
  assert.match(topicStatus(lightOk).checks.find((c) => c.key === 'length')!.label, /本频道 ≤ 3000 字/)

  // 少儿 2500 同一口径
  const kid = { ...formReady, channel: '少儿 / 青少年文学（少年向）', chapterWords: 5000 } as unknown as Project
  assert.match(topicStatus(kid).checks.find((c) => c.key === 'length')!.label, /上限 2500 字/)
})

test('总览九阶段：val 用合成数，done 仍要求两层都过', () => {
  const base = {
    project: formReady,
    chapters: [],
    characterCount: 0,
    volumes: [],
    dirDone: 0,
    dirTotal: 1,
    opsDays: 0,
    retentionCount: 0,
    foreshadowCount: 0,
    settingFilled: 0,
  }
  const short = getStageStatuses({ ...base, topicGate: { ok: false, done: 2, total: 4 } }).find((s) => s.to === '/setup')!
  assert.equal(short.done, false)
  assert.equal(short.val, '9/11')

  const full = getStageStatuses({ ...base, topicGate: { ok: true, done: 4, total: 4 } }).find((s) => s.to === '/setup')!
  assert.equal(full.done, true)
  assert.equal(full.val, '玄幻 · 男频')
})
