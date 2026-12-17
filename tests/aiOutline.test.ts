import test from 'node:test'
import assert from 'node:assert/strict'
import {
  matchDrafts,
  mergeVolumeDraft,
  outlineContext,
  outlineDraftMessages,
  outlineReviewMessages,
  parseOutlineDraft,
  parseOutlineReview,
} from '../src/lib/aiOutline'
import type { DirectionProfile, Project, VolumeRow } from '../src/db/types'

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

const DIR: DirectionProfile = {
  projectId: 1,
  pov: '第一人称',
  structure: '单线推进',
  tone: '悬疑压迫',
  style: '白描快节奏',
  mainPleasure: '揭秘',
  mainHook: '危机',
  likeWhat: '',
  different: '',
  oneLine: '',
  discipline: ['不写长说明段', '', ''],
  note: '',
  updatedAt: 1,
}

const vol = (over: Partial<VolumeRow>): VolumeRow => ({
  projectId: 1,
  index: 1,
  order: 1,
  title: '',
  goal: '',
  conflict: '',
  climax: '',
  hook: '',
  fromChapter: null,
  toChapter: null,
  createdAt: 1,
  updatedAt: 1,
  ...over,
})

test('上下文：含书名、方向六维与已有卷四件事', () => {
  const vols = [vol({ index: 1, title: '起势', goal: '主角立足', conflict: '同门排挤', fromChapter: 1, toChapter: 30 })]
  const ctx = outlineContext(PROJECT, DIR, vols)
  assert.ok(ctx.includes('物业怪谈'))
  assert.ok(ctx.includes('主线爽点：揭秘'))
  assert.ok(ctx.includes('高潮'))
  assert.ok(ctx.includes('主角立足'))
  assert.ok(ctx.includes('同门排挤'))
})

test('草稿消息：要求只补空白、只输出 JSON 数组，不写正文', () => {
  const text = outlineDraftMessages(PROJECT, DIR, []).map((m) => m.content).join('\n')
  assert.ok(/不要改写手写内容|保留/.test(text))
  assert.ok(/只输出一个 JSON 数组/.test(text))
  assert.ok(/不写正文/.test(text))
})

test('评审消息：对照主线爽点与钩子，只挑问题', () => {
  const text = outlineReviewMessages(PROJECT, DIR, []).map((m) => m.content).join('\n')
  assert.ok(/偏离主线|高潮缺位|钩子断档/.test(text))
  assert.ok(/JSON 数组/.test(text))
})

test('解析草稿：代码块包裹可识别，脏条目跳过', () => {
  const raw = `\`\`\`json
[
  {"index": 1, "title": "起势", "goal": "立足", "conflict": "排挤", "climax": "夺魁", "hook": "秘境"},
  {"index": 2, "goal": ""},
  "不是对象"
]
\`\`\``
  const drafts = parseOutlineDraft(raw)
  assert.equal(drafts.length, 1)
  assert.equal(drafts[0].index, 1)
  assert.equal(drafts[0].goal, '立足')
  assert.equal(drafts[0].hook, '秘境')
})

test('解析评审：缺问题或缺建议的条目跳过', () => {
  const reviews = parseOutlineReview(JSON.stringify([
    { volume: '第 1 卷', issue: '高潮缺位', suggestion: '把小比夺魁提到卷末' },
    { volume: '第 2 卷', issue: '', suggestion: '' },
  ]))
  assert.equal(reviews.length, 1)
  assert.equal(reviews[0].volume, '第 1 卷')
})

test('合并：默认只补空白，手写非空字段不动', () => {
  const v = vol({ goal: '主角立足', conflict: '' })
  const draft = { index: 1, title: '起势', goal: '另写一个目标', conflict: '同门排挤', climax: '夺魁', hook: '秘境' }
  const { patch, filled } = mergeVolumeDraft(v, draft)
  assert.equal(patch.goal, undefined, '手写目标不能被覆盖')
  assert.equal(patch.title, '起势')
  assert.equal(patch.conflict, '同门排挤')
  assert.equal(patch.climax, '夺魁')
  assert.equal(patch.hook, '秘境')
  assert.equal(filled, 4)
})

test('合并：勾选覆盖才替换手写字段', () => {
  const v = vol({ goal: '主角立足' })
  const draft = { index: 1, title: '', goal: '新目标', conflict: '', climax: '', hook: '' }
  const { patch, filled } = mergeVolumeDraft(v, draft, true)
  assert.equal(patch.goal, '新目标')
  assert.equal(filled, 1)
})

test('对齐：草稿按卷号匹配已有卷，对不上号的忽略（不新建卷）', () => {
  const vols = [vol({ index: 1 }), vol({ index: 3 })]
  const drafts = [
    { index: 1, title: '一', goal: 'g1', conflict: '', climax: '', hook: '' },
    { index: 2, title: '二', goal: 'g2', conflict: '', climax: '', hook: '' },
    { index: 3, title: '三', goal: 'g3', conflict: '', climax: '', hook: '' },
  ]
  const matched = matchDrafts(vols, drafts)
  assert.equal(matched.length, 2)
  assert.deepEqual(matched.map((m) => m.volume.index).sort(), [1, 3])
})
