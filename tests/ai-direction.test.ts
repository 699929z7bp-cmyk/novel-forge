import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applyAiDirection,
  directionMessages,
  parseDirectionPlan,
  type AiDirectionPlan,
} from '../src/lib/aiDirection'
import type { DirectionProfile, Project } from '../src/db/types'

const PLAN = {
  pov: '第三人称限知',
  structure: '单线推进',
  tone: '悬疑压迫',
  style: '白描快节奏',
  mainPleasure: '揭秘',
  mainHook: '危机',
  likeWhat: '像《我在规则怪谈里当物业》这种规则流日常',
  different: '主角靠业主满意度 KPI 存活，不是靠打怪',
  discipline: [
    '不写超过 300 字的设定说明文',
    '不让主角连续两章被动挨打',
    '不为爽让反派降智',
  ],
  reason: '悬疑 + 规则流适合单线压迫，主角的 KPI 是可持续的危机来源。',
}

const DIR: DirectionProfile = {
  projectId: 1,
  pov: '第一人称',
  structure: '',
  tone: '',
  style: '',
  mainPleasure: '',
  mainHook: '',
  likeWhat: '',
  different: '',
  oneLine: '',
  discipline: ['', '', ''],
  note: '',
  updatedAt: 1,
}

const PROJECT: Project = {
  title: '物业怪谈',
  genreGroup: '悬疑',
  subGenres: ['规则怪谈'],
  tags: ['系统', '规则怪谈'],
  pitch: '物业经理靠业主满意度在怪谈里活下来',
  channel: '男频付费',
  targetWords: 1000000,
  chapterWords: 2500,
  dailyWords: 6000,
  stockWords: 0,
  startDate: '2026-12-15',
  createdAt: 1,
  updatedAt: 1,
}

test('解析合法草稿：允许代码块包裹，六维必须回到选项表原值', () => {
  const plan = parseDirectionPlan(`\`\`\`json\n${JSON.stringify(PLAN, null, 2)}\n\`\`\``)
  assert.equal(plan.pov, '第三人称限知')
  assert.equal(plan.structure, '单线推进')
  assert.equal(plan.mainPleasure, '揭秘')
  assert.deepEqual(plan.discipline, PLAN.discipline)
  assert.ok(plan.reason?.includes('KPI'))
})

test('自造选项整张退回，并列出允许值', () => {
  assert.throws(
    () => parseDirectionPlan(JSON.stringify({ ...PLAN, pov: '第一视角' })),
    /不在选项表里.*第一视角.*第一人称/s,
  )
})

test('纪律不足三条直接失败，不写半张方向', () => {
  assert.throws(
    () => parseDirectionPlan(JSON.stringify({ ...PLAN, discipline: ['不写设定说明文'] })),
    /不足 3 条/,
  )
})

test('定位太长直接失败，不截断成半句话', () => {
  assert.throws(
    () => parseDirectionPlan(JSON.stringify({ ...PLAN, different: '差'.repeat(121) })),
    /太长/,
  )
})

test('默认只补空白：已选视角不动，空位和纪律才进 patch', () => {
  const { patch, filled } = applyAiDirection(DIR, PLAN as AiDirectionPlan)
  assert.equal(patch.pov, undefined)
  assert.equal(patch.structure, '单线推进')
  assert.equal(patch.likeWhat, PLAN.likeWhat)
  assert.deepEqual(patch.discipline, PLAN.discipline)
  assert.equal(filled, 8) // 7 个空字段 + 纪律 1 项
})

test('勾选覆盖：八项与纪律整组替换', () => {
  const { patch } = applyAiDirection(DIR, PLAN as AiDirectionPlan, true)
  assert.equal(patch.pov, '第三人称限知')
  assert.equal(patch.structure, '单线推进')
  assert.equal(patch.tone, '悬疑压迫')
  assert.equal(patch.style, '白描快节奏')
  assert.equal(patch.mainPleasure, '揭秘')
  assert.equal(patch.mainHook, '危机')
  assert.equal(patch.likeWhat, PLAN.likeWhat)
  assert.equal(patch.different, PLAN.different)
  assert.deepEqual(patch.discipline, PLAN.discipline)
})

test('提示词带全部真实选项，并明确只能输出 JSON', () => {
  const text = directionMessages(PROJECT, DIR).map((m) => m.content).join('\n')
  for (const v of ['第一人称', '第三人称限知', '群像多线', '悬疑压迫', '白描快节奏', '揭秘', '危机']) {
    assert.ok(text.includes(v), `提示词缺选项 ${v}`)
  }
  assert.ok(text.includes('物业怪谈'))
  assert.ok(/只输出一个 JSON 对象/.test(text))
  assert.ok(/不要 Markdown/.test(text))
  assert.ok(/不写正文/.test(text))
})
