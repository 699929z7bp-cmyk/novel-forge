import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { dsMapBook } from '../src/lib/daosearch'

const raw = {
  source: 'qidian',
  source_book_id: '1010868264',
  title: { zh: '诡秘之主', en: 'Lord of Mysteries' },
  author: { zh: '爱潜水的乌贼', en: 'The Squid' },
  genre: { zh: '玄幻', en: 'Eastern Fantasy' },
  status: 'completed',
  word_count: 4467719,
  synopsis_excerpt: '蒸汽与机械的浪潮中',
  tags: [{ zh: '蒸汽朋克' }, { zh: '穿越' }],
  metrics: [
    { key: 'monthly_votes', label: 'Votes', value: 47000 },
    { key: 'recommendation_votes', label: 'Recs', value: 37500000 },
  ],
}

test('dsMapBook：中文题名/作者优先，字数换算成万字', () => {
  const b = dsMapBook(raw, 212)
  assert.equal(b.title, '诡秘之主')
  assert.equal(b.author, '爱潜水的乌贼')
  assert.equal(b.words, 447)
  assert.equal(b.position, 212)
})

test('dsMapBook：题材进标签首位、与原标签去重；英文简介不展示', () => {
  const b = dsMapBook(raw)
  assert.deepEqual(b.tags, ['玄幻', '蒸汽朋克', '穿越'])
  assert.equal(b.synopsis, '')
})

test('dsMapBook：状态原值保留，热度全量译成中文、不出现英文', () => {
  const b = dsMapBook(raw)
  assert.equal(b.status, 'completed')
  assert.ok(b.hot.includes('月票'), b.hot)
  assert.ok(b.hot.includes('推荐票'), b.hot)
  assert.ok(!/Votes|Recs/.test(b.hot), b.hot)
})

test('dsMapBook：缺中文时回退英文，空对象给空题名不炸', () => {
  const en = dsMapBook({ title: { en: 'Only English' }, author: { en: 'A' } })
  assert.equal(en.title, 'Only English')
  const empty = dsMapBook({})
  assert.equal(empty.title, '')
  assert.equal(empty.words, 0)
})
