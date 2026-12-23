import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  parseLibIndex,
  libScore,
  searchLib,
  topCats,
  catName,
  isCollected,
  materialFromLib,
  type LibIndex,
  type LibIndexItem,
} from '../src/lib/library'

const it = (o: Partial<LibIndexItem> & { id: string; title: string }): LibIndexItem => ({
  key: 'cat-01',
  framework: 'RTF',
  desc: '',
  tags: [],
  len: 100,
  ...o,
})

const idx: LibIndex = {
  v: 1,
  built: '2026-12-23',
  source: 'test',
  cats: [
    { key: 'cat-01', name: '剧情结构', n: 3 },
    { key: 'cat-02', name: '人物描写', n: 1 },
  ],
  items: [
    it({ id: 'a', title: '开篇·退婚逆袭', tags: ['开篇', '退婚'], desc: '羞辱与逆袭', len: 800 }),
    it({ id: 'b', title: '开篇·重生复仇', tags: ['开篇', '重生'], desc: '带记忆回到关键时间点', len: 900 }),
    it({ id: 'c', title: '五感场景描写', tags: ['场景', '描写'], desc: '雨夜杀人', key: 'cat-02', len: 700 }),
    it({ id: 'd', title: '甜宠相遇', tags: ['甜宠', '相遇'], desc: '命运般相遇', len: 600 }),
  ],
}

test('索引紧凑数组能解析成对象，坏行不炸', () => {
  const p = parseLibIndex({
    v: 1,
    cats: [{ key: 'cat-01', name: '剧情结构', n: 2 }],
    items: [
      ['s1', 'cat-01', 'RTF', '开篇·退婚逆袭', '羞辱与逆袭', ['开篇', '退婚'], 800],
      ['s2'],
      ['', 'cat-01', '', '没 id 的行', '', [], 1],
    ],
  })
  assert.equal(p.items.length, 1)
  assert.equal(p.items[0].title, '开篇·退婚逆袭')
  assert.deepEqual(p.items[0].tags, ['开篇', '退婚'])
  assert.equal(p.items[0].len, 800)
})

test('标题命中分数高于标签高于描述', () => {
  const q = ['开篇']
  const titleHit = libScore(it({ id: 'x', title: '开篇·退婚逆袭' }), q, '开篇')
  const tagHit = libScore(it({ id: 'y', title: '别的东西', tags: ['开篇'] }), q, '开篇')
  const descHit = libScore(it({ id: 'z', title: '别的东西', desc: '含开篇两字' }), q, '开篇')
  assert.ok(titleHit > tagHit)
  assert.ok(tagHit > descHit)
  assert.equal(libScore(it({ id: 'n', title: '无关' }), q, '开篇'), 0)
})

test('多关键词是 AND：必须都命中', () => {
  const r = searchLib(idx, '开篇 退婚')
  assert.deepEqual(r.hits.map((x) => x.id), ['a'])
  assert.equal(r.total, 1)
})

test('分类筛选只在该类里搜', () => {
  assert.deepEqual(searchLib(idx, '描写', { cat: 'cat-02' }).hits.map((x) => x.id), ['c'])
  assert.equal(searchLib(idx, '描写', { cat: 'cat-01' }).total, 0)
})

test('空查询按字数从多到少，不做无意义排序', () => {
  const r = searchLib(idx, '   ')
  assert.deepEqual(r.hits.map((x) => x.id), ['b', 'a', 'c', 'd'])
  assert.equal(r.total, 4)
})

test('limit 生效但 total 报全量', () => {
  const r = searchLib(idx, '', { limit: 2 })
  assert.equal(r.hits.length, 2)
  assert.equal(r.total, 4)
})

test('topCats 按条数降序，catName 兜底未分类', () => {
  assert.deepEqual(topCats(idx, 1).map((c) => c.key), ['cat-01'])
  assert.equal(catName(idx, 'cat-02'), '人物描写')
  assert.equal(catName(idx, 'nope'), '未分类')
})

test('已收录判断只看 lib:id 标签', () => {
  assert.equal(isCollected([{ tags: ['内置素材', 'lib:a'] }], 'a'), true)
  assert.equal(isCollected([{ tags: ['内置素材'] }], 'a'), false)
  assert.equal(isCollected([], 'a'), false)
})

test('收进本项目：出处写进正文首行，标签带 lib:id', () => {
  const row = materialFromLib(idx.items[0], { id: 'a', title: '开篇·退婚逆袭', framework: 'RTF', tags: ['开篇'], content: '正文内容' }, {
    projectId: 7,
    order: 3,
    catLabel: '剧情结构',
    now: 1700000000000,
  })
  assert.equal(row.projectId, 7)
  assert.equal(row.kind, '桥段')
  assert.equal(row.title, '开篇·退婚逆袭')
  assert.match(row.content, /^【剧情结构 · RTF】\n正文内容$/)
  assert.deepEqual(row.tags, ['开篇', '退婚', '内置素材', 'lib:a'])
  assert.equal(row.order, 3)
  assert.equal(row.chapterRef, null)
})

test('分片没取到时至少留出处行，不写空内容', () => {
  const row = materialFromLib(idx.items[0], undefined, { projectId: 1, order: 1, catLabel: '剧情结构', now: 1 })
  assert.equal(row.content, '【剧情结构 · RTF】')
})

/* ------- 真实产物体检：构建脚本跑歪了这里会先炸，不必等 e2e ------- */
const libDir = path.join(process.cwd(), 'public', 'library')

test('真实索引：≥6000 条、id 唯一、分类计数与分片条数一致', () => {
  const raw = JSON.parse(fs.readFileSync(path.join(libDir, 'index.json'), 'utf8'))
  const real = parseLibIndex(raw)
  assert.ok(real.items.length >= 6000, `索引只有 ${real.items.length} 条，低于 6000`)
  assert.equal(new Set(real.items.map((x) => x.id)).size, real.items.length, '有重复 id')
  assert.ok(real.cats.length >= 30, `分类只有 ${real.cats.length} 个`)
  const total = real.cats.reduce((n, c) => n + c.n, 0)
  assert.equal(total, real.items.length, '分类计数之和与条目数不一致')

  for (const c of real.cats) {
    const file = path.join(libDir, 'shard', `${c.key}.json`)
    assert.ok(fs.existsSync(file), `缺分片 ${c.key}（${c.name}）`)
    const shard = JSON.parse(fs.readFileSync(file, 'utf8')) as { id: string; content: string }[]
    assert.equal(shard.length, c.n, `${c.name} 分片条数 ${shard.length} ≠ 索引 ${c.n}`)
    assert.ok(shard.every((x) => typeof x.content === 'string' && x.content.length > 0), `${c.name} 有正文为空的条目`)
  }
})

test('真实索引里的条目都能在分片里找到正文（抽查每类第一条）', () => {
  const real = parseLibIndex(JSON.parse(fs.readFileSync(path.join(libDir, 'index.json'), 'utf8')))
  for (const c of real.cats.slice(0, 8)) {
    const first = real.items.find((x) => x.key === c.key)!
    const shard = JSON.parse(fs.readFileSync(path.join(libDir, 'shard', `${c.key}.json`), 'utf8')) as { id: string }[]
    assert.ok(shard.some((x) => x.id === first.id), `${c.name} 里找不到 ${first.id}`)
  }
})
