import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildChapterPlanCsv, buildChapterPlanMd } from '../src/lib/export/chapterPlan'
import type { ChapterRow, CharacterRow, Project, VolumeRow } from '../src/db/types'

const dec = (u: Uint8Array): string => new TextDecoder('utf-8').decode(u)

const project: Project = {
  title: '规则怪谈「物业」',
  genreGroup: '都市',
  subGenres: ['都市异能'],
  tags: ['规则怪谈'],
  topicLine: '值班表',
  pitch: '夜班物业。',
  pitchChecks: [],
  channel: '短篇',
  targetWords: 30000,
  chapterWords: 2000,
  dailyWords: 3000,
  stockWords: 6000,
  startDate: '2026-01-01',
}

const characters: CharacterRow[] = [
  {
    id: 1,
    projectId: 1,
    createdAt: 0,
    updatedAt: 0,
    name: '陈默',
    aliases: [],
    role: '主角',
    want: '',
    obstacle: '',
    relationCurve: '',
    firstChapter: null,
  },
  {
    id: 2,
    projectId: 1,
    createdAt: 0,
    updatedAt: 0,
    name: '林岚',
    aliases: [],
    role: '配角',
    want: '',
    obstacle: '',
    relationCurve: '',
    firstChapter: null,
  },
]

const ch = (index: number, over: Partial<ChapterRow> = {}): ChapterRow => ({
  id: index,
  projectId: 1,
  index,
  title: `第${index}章`,
  goal: '本章目标',
  conflict: '核心冲突',
  hookType: '危机',
  pleasureType: '升级',
  characterIds: [1, 2],
  wordTarget: 2000,
  content: '',
  status: 'draft',
  storyDay: index,
  writtenAt: null,
  createdAt: 0,
  updatedAt: 0,
  ...over,
})

const vols: VolumeRow[] = [
  {
    projectId: 1,
    index: 1,
    order: 1,
    title: '第一卷',
    goal: '',
    conflict: '',
    climax: '',
    hook: '',
    fromChapter: 1,
    toChapter: 1,
    createdAt: 0,
    updatedAt: 0,
  },
]

test('CSV：表头含全部细纲列，字段完整，人物按 id 绑姓名', () => {
  const file = buildChapterPlanCsv({ project, chapters: [ch(1)], volumes: vols, characters })
  const text = dec(file.bytes)
  // TextDecoder 默认吞掉 BOM，直接看原始字节 EF BB BF
  assert.deepEqual(Array.from(file.bytes.subarray(0, 3)), [0xef, 0xbb, 0xbf], '开头要有 BOM，Excel 打开中文不乱码')
  assert.match(text, /^卷,章号,标题,故事天,本章目标,核心冲突,钩子,爽点,出场人物,支线,视角,标签,目标字数,状态/)
  assert.match(text, /陈默、林岚/)
  assert.match(text, /第 1 卷 · 第一卷/)
  assert.match(text, /,1,第1章,1,本章目标,核心冲突,危机,升级,陈默、林岚,,,,2000,草稿/)
})

test('CSV：按卷分组，未分卷的章归入「未分卷」', () => {
  const file = buildChapterPlanCsv({ project, chapters: [ch(1), ch(99)], volumes: vols, characters })
  const text = dec(file.bytes)
  const lines = text.replace(/^\uFEFF/, '').trim().split('\r\n')
  assert.equal(lines[1].startsWith('第 1 卷 · 第一卷,'), true)
  assert.equal(lines[2].startsWith('未分卷,'), true)
})

test('MD：按卷分段，卷标题带区间，表格表头与人物名齐全', () => {
  const file = buildChapterPlanMd({ project, chapters: [ch(1)], volumes: vols, characters })
  const text = dec(file.bytes)
  assert.match(text, /## 第 1 卷 · 第一卷（第 1–1 章）/)
  assert.match(text, /\| 章号 \| 标题 \| 故事天 \| 本章目标 \| 核心冲突 \| 钩子 \| 爽点 \| 出场人物 \| 支线 \| 视角 \| 标签 \| 目标字数 \| 状态 \|/)
  assert.match(text, /\| 1 \| 第1章 \| 1 \| 本章目标 \| 核心冲突 \| 危机 \| 升级 \| 陈默、林岚 \|  \|  \|  \| 2000 \| 草稿 \|/)
})

test('CSV：支线 / 视角 / 标签随章写出', () => {
  const row = ch(1, { sideLine: '复仇线', viewpoint: '第三人称 · 沈砚', tags: ['铺垫', '高潮'] })
  const file = buildChapterPlanCsv({ project, chapters: [row], volumes: [], characters })
  const text = dec(file.bytes)
  assert.match(text, /复仇线/)
  assert.match(text, /第三人称 · 沈砚/)
  assert.match(text, /铺垫、高潮/)
})

test('CSV：字段含逗号 / 引号时整体加引号转义', () => {
  const row = ch(1, { title: '标题,带逗号', goal: '他说"你好"' })
  const file = buildChapterPlanCsv({ project, chapters: [row], volumes: [], characters })
  const text = dec(file.bytes)
  assert.match(text, /"标题,带逗号"/)
  assert.match(text, /"他说""你好"""/)
})

test('空细纲抛人话错误，不导出只有表头的空文件', () => {
  assert.throws(
    () => buildChapterPlanCsv({ project, chapters: [], volumes: [], characters }),
    /还没有细纲可导出/,
  )
  assert.throws(
    () => buildChapterPlanMd({ project, chapters: [], volumes: [], characters }),
    /还没有细纲可导出/,
  )
})

test('状态定稿映射为中文展示值', () => {
  const file = buildChapterPlanCsv({ project, chapters: [ch(1, { status: 'done' })], volumes: [], characters })
  assert.match(dec(file.bytes), /,定稿/)
})
