/**
 * 设定集导出（D1）：树结构、三种渲染、空字段与空库的口径。
 *
 * 为什么这些事必须有用例守着：
 * 导出的文件是**离开应用**的交付物 —— 用户不会在导完之后再回来核对。
 * 一旦字段串行、条目漏掉、或者导出一份只有标题的空文件，问题要到投稿被拒那天才发现。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildBibleDoc, buildBibleFile, bibleToDocx, bibleToHtml, bibleToMd, type BibleInput } from '../src/lib/export/bible'
import type { CharacterRow, FactionRow, Project, TermRow, VolumeRow } from '../src/db/types'

const NOW = Date.UTC(2026, 11, 16, 4, 30)

const project = {
  id: 1,
  gid: 'g-project',
  title: '青蚨记',
  genreGroup: '玄幻',
  subGenres: ['东方玄幻'],
  channel: '男频免费',
  targetWords: 200000,
  createdAt: NOW,
  updatedAt: NOW,
} as unknown as Project

const base = (): BibleInput => ({
  project,
  volumes: [],
  worldDims: [],
  goldenFingers: [],
  factions: [],
  characters: [],
  relations: [],
  terms: [],
  constraints: [],
  numericFacts: [],
  timeline: [],
})

test('设定集：一条设定都没有时，树是空的（页面据此报错，而不是导一份空文件）', () => {
  const doc = buildBibleDoc(base(), NOW)
  assert.equal(doc.sections.length, 0)
  // 概览仍然在：它回答「哪一栏一条都没写」，不是内容
  assert.ok(doc.counts.some(([k]) => k === '名词'))
})

test('设定集：空字段不输出，不占位', () => {
  const input = base()
  input.terms = [
    {
      id: 1,
      projectId: 1,
      name: '青蚨',
      type: '物品',
      definition: '   ',
      aliases: [],
      note: '',
      createdAt: NOW,
      updatedAt: NOW,
    } as unknown as TermRow,
  ]
  const doc = buildBibleDoc(input, NOW)
  const items = doc.sections[0].blocks.find((b) => b.kind === 'items')
  assert.ok(items && items.kind === 'items')
  assert.equal(items.items.length, 1)
  assert.equal(items.items[0].title, '青蚨')
  assert.deepEqual(items.items[0].fields, [], '空定义不该留下一个「定义：」空行')
  assert.match(items.items[0].meta ?? '', /物品/)
})

test('设定集：名词按类型分组，类型写在 meta 里而不是当字段', () => {
  const mk = (id: number, name: string, type: string): TermRow =>
    ({ id, projectId: 1, name, type, definition: `${name}的定义`, aliases: [], createdAt: NOW, updatedAt: NOW }) as unknown as TermRow
  const input = base()
  input.terms = [mk(1, '青蚨', '物品'), mk(2, '临江新村', '地名'), mk(3, '铜钱', '物品')]
  const doc = buildBibleDoc(input, NOW)
  const blocks = doc.sections[0].blocks.filter((b) => b.kind === 'items')
  assert.equal(blocks.length, 2, '两种类型 → 两段，不是一锅粥')
  const titles = blocks.flatMap((b) => (b.kind === 'items' ? b.items.map((i) => i.title) : []))
  assert.deepEqual(titles.sort(), ['临江新村', '铜钱', '青蚨'].sort())
})

test('设定集：释放卷的口径与设定页一致（null 是未标，0 是卷前）', () => {
  const input = base()
  input.factions = [
    { id: 1, projectId: 1, name: '听雪楼', type: '宗门', revealVolume: null, order: 1, allies: [], enemies: [], ideology: '', stance: '', note: '', createdAt: NOW, updatedAt: NOW },
    { id: 2, projectId: 1, name: '朝天阙', type: '官府', revealVolume: 0, order: 2, allies: [], enemies: ['听雪楼'], ideology: '', stance: '', note: '', createdAt: NOW, updatedAt: NOW },
    { id: 3, projectId: 1, name: '青蚨会', type: '帮派', revealVolume: 3, order: 3, allies: ['听雪楼'], enemies: [], ideology: '', stance: '', note: '', createdAt: NOW, updatedAt: NOW },
  ] as unknown as FactionRow[]
  const doc = buildBibleDoc(input, NOW)
  const items = doc.sections[0].blocks[0]
  assert.ok(items.kind === 'items')
  assert.equal(items.items[0].meta, '宗门 · 未标释放')
  assert.equal(items.items[1].meta, '官府 · 卷前释放')
  assert.equal(items.items[2].meta, '帮派 · 卷 3 释放')
  // 盟友 / 敌对是外键名，导出时用顿号连，不能丢
  assert.deepEqual(items.items[1].fields.find(([k]) => k === '敌对'), ['敌对', '听雪楼'])
})

test('设定集：人物条目带关系，且双向都能查到（A→B 一条边，B 也看得见 A）', () => {
  const mkChar = (id: number, name: string): CharacterRow =>
    ({ id, projectId: 1, name, aliases: [], role: '', want: '', obstacle: '', relationCurve: '', firstChapter: null, createdAt: NOW, updatedAt: NOW }) as unknown as CharacterRow
  const input = base()
  input.characters = [mkChar(1, '李剑'), mkChar(2, '沈九')]
  input.relations = [{ id: 1, projectId: 1, fromId: 1, toId: 2, type: '师徒', sinceChapter: 3, note: '', createdAt: NOW, updatedAt: NOW }]
  const doc = buildBibleDoc(input, NOW)
  const items = doc.sections[0].blocks[0]
  assert.ok(items.kind === 'items')
  const a = items.items.find((i) => i.title === '李剑')?.fields.find(([k]) => k === '关系')?.[1] ?? ''
  const b = items.items.find((i) => i.title === '沈九')?.fields.find(([k]) => k === '关系')?.[1] ?? ''
  assert.match(a, /沈九 · 师徒（第 3 章起）/)
  assert.match(b, /李剑 · 师徒（第 3 章起）/)
})

test('设定集：Markdown 有目录、有锚点标题、表格能过 Markdown', () => {
  const input = base()
  input.terms = [{ id: 1, projectId: 1, name: '青蚨', type: '物品', definition: '会飞的铜钱', aliases: ['飞钱'], createdAt: NOW, updatedAt: NOW } as unknown as TermRow]
  input.powerSystem = {
    projectId: 1,
    tiers: [{ name: '淬体', mark: '一', condition: '负重百斤' }],
    advance: '打熬筋骨',
    jumpRule: '',
    ceiling: '凡人止步',
    relation: '',
    updatedAt: NOW,
  }
  const md = bibleToMd(buildBibleDoc(input, NOW))
  assert.match(md, /^# 青蚨记 · 设定集/m)
  assert.match(md, /## 目录/)
  assert.match(md, /\| 等级 \| 标记 \| 晋级条件 \| 释放卷 \|/)
  assert.match(md, /\*\*别称\*\*：飞钱/)
})

test('设定集：HTML 自包含（不带外链 / 不带 JS），元信息做转义', () => {
  const input = base()
  input.project = { ...project, title: '<script>alert(1)</script>' } as Project
  input.terms = [{ id: 1, projectId: 1, name: '青蚨', type: '物品', definition: '<b>会飞</b>', createdAt: NOW, updatedAt: NOW } as unknown as TermRow]
  const html = bibleToHtml(buildBibleDoc(input, NOW))
  assert.ok(html.startsWith('<!doctype html>'))
  assert.ok(!/<script/i.test(html), '导出页不许带脚本：发给别人看的东西不该能执行代码')
  assert.ok(!/https?:\/\//.test(html.replace(/http:\/\/schemas[^"]*/g, '')), '不许有外链，断网也要能看')
  assert.match(html, /&lt;script&gt;/)
  assert.match(html, /&lt;b&gt;会飞&lt;\/b&gt;/)
})

test('设定集：DOCX 是合规 zip（PK 头 + document.xml），不是改后缀的 HTML', () => {
  const input = base()
  input.constraints = [
    { id: 1, projectId: 1, label: '铜钱不能凭空生', abilityKeyword: '青蚨', forbidKeyword: '凭空', note: '', enabled: true, createdAt: NOW, updatedAt: NOW },
  ] as unknown as BibleInput['constraints']
  const bytes = bibleToDocx(buildBibleDoc(input, NOW))
  assert.equal(bytes[0], 0x50)
  assert.equal(bytes[1], 0x4b)
  const txt = new TextDecoder().decode(bytes)
  assert.match(txt, /word\/document\.xml/)
  assert.match(txt, /w:document/)
})

test('设定集：文件名带项目名与时间戳，非法字符被换掉', () => {
  const input = base()
  input.project = { ...project, title: '青蚨/记:上' } as Project
  input.terms = [{ id: 1, projectId: 1, name: 'a', type: '物品', definition: 'b', createdAt: NOW, updatedAt: NOW } as unknown as TermRow]
  const file = buildBibleFile(buildBibleDoc(input, NOW), 'md')
  assert.ok(!/[\\/:*?"<>|]/.test(file.name), `文件名里不能有路径字符：${file.name}`)
  assert.match(file.name, /^青蚨_记_上-设定集-20261216-\d{4}\.md$/)
  assert.equal(file.mime, 'text/markdown;charset=utf-8')
})

test('设定集：同一份数据导出三次，内容一致（没有随机 / 没有读时钟）', () => {
  const input = base()
  input.terms = [{ id: 1, projectId: 1, name: '青蚨', type: '物品', definition: '会飞的铜钱', createdAt: NOW, updatedAt: NOW } as unknown as TermRow]
  const a = bibleToMd(buildBibleDoc(input, NOW))
  const b = bibleToMd(buildBibleDoc(input, NOW))
  assert.equal(a, b)
})

const mkVol = (over: Partial<VolumeRow>): VolumeRow => ({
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
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
})

test('设定集：分卷大纲逐卷输出区间、四件事与估算字数，空字段不占位', () => {
  const input = base()
  input.volumes = [
    mkVol({ index: 1, title: '起势', goal: '主角立足', conflict: '', climax: '小比夺魁', hook: '秘境入口', fromChapter: 1, toChapter: 30 }),
    mkVol({ index: 2, title: '回落', goal: '', conflict: '', climax: '', hook: '' }),
  ]
  const doc = buildBibleDoc(input, NOW)
  const sec = doc.sections.find((s) => s.id === 'volumes')
  assert.ok(sec, '有卷就该出分卷大纲节')
  const itemsBlock = sec.blocks.find((b) => b.kind === 'items')
  assert.ok(itemsBlock && itemsBlock.kind === 'items')
  assert.equal(itemsBlock.items.length, 2)
  const first = itemsBlock.items[0]
  assert.match(first.title, /第 1 卷 · 起势/)
  assert.match(first.meta, /第 1–30 章/)
  assert.match(first.meta, /字/)
  assert.equal(first.fields.find(([k]) => k === '目标')?.[1], '主角立足')
  assert.equal(first.fields.find(([k]) => k === '冲突'), undefined, '空冲突不留下空行')
  assert.deepEqual(itemsBlock.items[1].fields, [], '四件事全空的卷不留空字段行')
})

test('设定集：分卷大纲进 Markdown / HTML / DOCX 三种渲染', () => {
  const input = base()
  input.volumes = [mkVol({ index: 1, title: '起势', goal: '主角立足', fromChapter: 1, toChapter: 20 })]
  const md = bibleToMd(buildBibleDoc(input, NOW))
  assert.match(md, /分卷大纲/)
  assert.match(md, /主角立足/)
  const html = bibleToHtml(buildBibleDoc(input, NOW))
  assert.match(html, /分卷大纲/)
  const docx = new TextDecoder().decode(bibleToDocx(buildBibleDoc(input, NOW)))
  assert.match(docx, /分卷大纲/)
})
