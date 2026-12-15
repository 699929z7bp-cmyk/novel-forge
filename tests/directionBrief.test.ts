import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { DirectionProfile } from '../src/db/types'
import {
  chapterDirectionHint,
  directionBrief,
  disciplineChecks,
  measureStyle,
  structureAdvice,
  styleNotes,
} from '../src/lib/directionBrief'

const base: DirectionProfile = {
  projectId: 1,
  pov: '第三人称限知',
  structure: '群像多线',
  tone: '悬疑压迫',
  style: '白描快节奏',
  mainPleasure: '打脸',
  mainHook: '悬念',
  likeWhat: '规则怪谈',
  different: '靠业主满意度 KPI 存活',
  oneLine: '',
  discipline: ['不写超过 300 字的设定说明文', '不让主角连续两章被动挨打', '每章至少推进一个具体目标'],
  note: '',
  updatedAt: 0,
}

test('方向简报：六个维度压成一行，并给 AI 六行', () => {
  const b = directionBrief(base)
  assert.equal(b.filled, true)
  assert.equal(b.line, '第三人称限知 · 群像多线 · 悬疑压迫 · 白描快节奏 · 打脸 · 悬念')
  assert.equal(b.aiLines[0], '视角：第三人称限知')
  assert.equal(b.aiLines[5], '钩子偏好：悬念')
  assert.ok(b.aiLines.length >= 6)
  assert.equal(directionBrief(undefined).aiLines.length, 0)
})

test('大纲建议：结构不同给不同的卷内节奏', () => {
  const multi = structureAdvice(base)
  assert.ok(multi)
  assert.ok(multi.points.some((p) => p.includes('交汇')))
  const single = structureAdvice({ ...base, structure: '单线推进' })
  assert.ok(single.points.some((p) => p.includes('主线')))
  assert.equal(structureAdvice({ ...base, structure: '' }), null)
})

test('文风对照：白描快节奏配长句要给一条注意', () => {
  const long = '他站在楼道尽头看着那扇门后面的光一点点熄灭然后又亮起来像有人在里面反复开关。'.repeat(25)
  const m = measureStyle([{ content: long }])
  assert.ok(m.words >= 500)
  assert.ok(m.avgSentence > 28)
  const notes = styleNotes('白描快节奏', m)
  assert.ok(notes.length >= 1)
  assert.match(notes[0].evidence, /平均句长/)
})

test('文风对照：短样本不下结论', () => {
  const m = measureStyle([{ content: '他进门。' }])
  assert.deepEqual(styleNotes('白描快节奏', m), [])
})

test('纪律检查：400 字纯说明段会被抓到，整段是台词就不再算说明文', () => {
  const exposition = '这是一段设定说明'.repeat(50)
  const dialogue = '「' + '这是一段设定说明'.repeat(50) + '」'
  assert.equal(disciplineChecks(exposition, ['不写超过 300 字的设定说明文'])[0].status, 'hit')
  assert.equal(disciplineChecks(dialogue, ['不写超过 300 字的设定说明文'])[0].status, 'ok')
})

test('纪律检查：连续两章被动挨打才提示', () => {
  const passive = '他被抓。他被审。他被逼。'
  const one = disciplineChecks(passive, ['不让主角连续两章被动挨打'], '')
  assert.equal(one[0].status, 'ok')
  const two = disciplineChecks(passive, ['不让主角连续两章被动挨打'], passive)
  assert.equal(two[0].status, 'hit')
})

test('纪律检查：章末套话能查，查不了的标人工', () => {
  assert.equal(disciplineChecks('他推开门。一切才刚刚开始。', ['章末不用「一切才刚刚开始」收尾'])[0].status, 'hit')
  const manual = disciplineChecks('正文', ['每章至少推进一个具体目标'])[0]
  assert.equal(manual.machine, false)
  assert.equal(manual.status, 'manual')
})

test('本章提示：爽点/钩子与方向对不上时标偏', () => {
  const ok = chapterDirectionHint(base, { pleasureType: '打脸', hookType: '悬念' })
  assert.equal(ok.drift, false)
  const drift = chapterDirectionHint(base, { pleasureType: '升级', hookType: '' })
  assert.equal(drift.drift, true)
  assert.equal(chapterDirectionHint(undefined, { pleasureType: '打脸', hookType: '' }), null)
})
