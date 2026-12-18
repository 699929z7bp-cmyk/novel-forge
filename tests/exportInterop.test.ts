import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildObsidianZip, buildProjectJson } from '../src/lib/export/interop'
import type { ChapterRow, Project, VolumeRow } from '../src/db/types'

const dec = (u: Uint8Array): string => new TextDecoder('utf-8').decode(u)

const project: Project = {
  title: '规则怪谈「物业」',
  genreGroup: '都市',
  subGenres: ['都市异能'],
  tags: ['规则怪谈', '职场'],
  topicLine: '一张能看见未来 24 小时报修单的值班表',
  pitch: '被业主投诉到想辞职的夜班物业，靠值班表活下来。',
  pitchChecks: ['why'],
  channel: '短篇',
  targetWords: 30000,
  chapterWords: 2000,
  dailyWords: 3000,
  stockWords: 6000,
  startDate: '2026-01-01',
}

const ch = (
  index: number,
  title: string,
  content: string,
  status: 'draft' | 'done' = 'draft',
  over: Partial<ChapterRow> = {},
): ChapterRow => ({
  projectId: 1,
  index,
  title,
  goal: '',
  conflict: '',
  hookType: '',
  pleasureType: '',
  characterIds: [],
  wordTarget: 2000,
  content,
  status,
  storyDay: null,
  writtenAt: index * 1000,
  createdAt: 0,
  updatedAt: 0,
  ...over,
})

test('Obsidian 包：一章一个 .md，带 front matter，文件名带零填充章号', () => {
  const file = buildObsidianZip(project, [ch(2, '第二夜', '第一段。\n第二段。'), ch(1, '守夜', '开头。', 'done')])
  const text = dec(file.bytes)
  assert.ok(file.name.endsWith('.zip'))
  // 索引页 + 两章，共三个文件
  assert.match(text, /规则怪谈「物业」\/规则怪谈「物业」\.md/)
  assert.match(text, /001 守夜\.md/)
  assert.match(text, /002 第二夜\.md/)
  assert.match(text, /chapter: 1/)
  assert.match(text, /status: done/)
  assert.match(text, /tags:\n {2}- 小说\n {2}- 规则怪谈/)
  assert.match(text, /- \[\[001 守夜\]\]/)
  // 段落之间必须有空行，否则 Obsidian 会把整章并成一段
  assert.match(text, /第一段。\n\n第二段。/)
})

test('Obsidian 包：空章不导出，章号不重排', () => {
  const file = buildObsidianZip(project, [ch(1, '有正文', '正文。'), ch(2, '空的', ''), ch(3, '也有', '正文。')])
  const text = dec(file.bytes)
  assert.match(text, /001 有正文\.md/)
  assert.doesNotMatch(text, /002/)
  assert.match(text, /003 也有\.md/)
})

test('Obsidian 包：书名带引号不截断 front matter', () => {
  const file = buildObsidianZip(project, [ch(1, '守夜', '正文。')])
  const text = dec(file.bytes)
  assert.match(text, /title: "第 1 章　守夜"/)
  assert.match(text, /book: "规则怪谈\\"物业\\""|book: "规则怪谈「物业」"/)
})

test('JSON 导出：字段固定、不含本地 id、章节按 index 排序', () => {
  const vols: VolumeRow[] = [
    {
      projectId: 1,
      index: 1,
      order: 1,
      title: '第一卷',
      goal: '主角立足',
      conflict: '宗门排挤',
      climax: '小比夺魁',
      hook: '秘境入口',
      fromChapter: 1,
      toChapter: 10,
      createdAt: 0,
      updatedAt: 0,
    },
  ]
  const file = buildProjectJson(project, [ch(2, '二', '正文二。'), ch(1, '一', '正文一。')], vols)
  const data = JSON.parse(dec(file.bytes))
  assert.equal(data.app, '墨稿')
  assert.equal(data.schema, 1)
  assert.equal(data.project.title, project.title)
  assert.equal(data.project.pitchChecks[0], 'why')
  assert.equal(data.chapters[0].index, 1)
  assert.equal(data.chapters[1].index, 2)
  assert.equal(data.chapters[1].words, 4)
  assert.equal(data.stats.chapters, 2)
  assert.equal(data.volumes[0].title, '第一卷')
  // 四件事与展示序必须带出，回导才不丢卷纲
  assert.equal(data.volumes[0].goal, '主角立足')
  assert.equal(data.volumes[0].conflict, '宗门排挤')
  assert.equal(data.volumes[0].climax, '小比夺魁')
  assert.equal(data.volumes[0].hook, '秘境入口')
  assert.equal(data.volumes[0].order, 1)
  assert.equal('id' in data.project, false)
  assert.equal('projectId' in data.chapters[0], false)
  assert.equal('id' in data.volumes[0], false)
})

test('JSON 导出：一章没写也能导，选题阶段就能交给外部', () => {
  const file = buildProjectJson(project, [], [])
  const data = JSON.parse(dec(file.bytes))
  assert.equal(data.stats.chapters, 0)
  assert.equal(data.chapters.length, 0)
  assert.equal(data.project.channel, '短篇')
})

test('JSON 导出：细纲字段随结构带出，交接 / 往返不丢', () => {
  const row = ch(1, '守夜', '正文。', 'draft', {
    goal: '摸清值班表规律',
    conflict: '电梯里多了一个人',
    hookType: '危机悬置',
    pleasureType: '解谜',
    characterIds: [5, 9],
    sideLine: '复仇线',
    viewpoint: '第三人称 · 沈砚',
    tags: ['铺垫'],
    wordTarget: 2400,
    storyDay: 7,
  })
  const file = buildProjectJson(project, [row], [])
  const data = JSON.parse(dec(file.bytes))
  const c = data.chapters[0]
  assert.equal(c.goal, '摸清值班表规律')
  assert.equal(c.conflict, '电梯里多了一个人')
  assert.equal(c.hookType, '危机悬置')
  assert.equal(c.pleasureType, '解谜')
  assert.deepEqual(c.characterIds, [5, 9])
  assert.equal(c.sideLine, '复仇线')
  assert.equal(c.viewpoint, '第三人称 · 沈砚')
  assert.deepEqual(c.tags, ['铺垫'])
  assert.equal(c.wordTarget, 2400)
  assert.equal(c.storyDay, 7)
  assert.equal('id' in c, false)
  assert.equal('projectId' in c, false)
})

test('Obsidian 包：front matter 带细纲字段', () => {
  const row = ch(1, '守夜', '正文。', 'draft', {
    goal: '摸清值班表规律',
    conflict: '电梯里多了一个人',
    hookType: '危机悬置',
    pleasureType: '解谜',
    characterIds: [5, 9],
    sideLine: '复仇线',
    viewpoint: '第三人称 · 沈砚',
    tags: ['铺垫'],
    wordTarget: 2400,
    storyDay: 7,
  })
  const file = buildObsidianZip(project, [row])
  const text = dec(file.bytes)
  assert.match(text, /goal: "摸清值班表规律"/)
  assert.match(text, /conflict: "电梯里多了一个人"/)
  assert.match(text, /hook: "危机悬置"/)
  assert.match(text, /pleasure: "解谜"/)
  assert.match(text, /characters: \[5, 9\]/)
  assert.match(text, /sideLine: "复仇线"/)
  assert.match(text, /viewpoint: "第三人称 · 沈砚"/)
  assert.match(text, /- 铺垫/)
  assert.match(text, /wordTarget: 2400/)
  assert.match(text, /storyDay: 7/)
})