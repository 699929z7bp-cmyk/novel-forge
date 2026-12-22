import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { characterSeen, unseenCharacters } from '../src/lib/characterTextIndex'

/** B1 / C-P0-1：人物 → 正文的实测索引 */

const ch = (index: number, content: string) => ({ index, content })

test('正名命中：首现、末现、累计次数、依据句', () => {
  const seen = characterSeen(
    [{ id: 1, name: '顾长风' }],
    [ch(1, '顾长风推门进来。'), ch(2, '没人说话。'), ch(3, '顾长风走了，顾长风没回头。')],
  )
  const hit = seen.get(1)!
  assert.equal(hit.firstSeen, 1)
  assert.equal(hit.lastSeen, 3)
  assert.equal(hit.hitCount, 3)
  assert.ok(hit.evidence.includes('顾长风'))
})

test('别名算同一个人：正名与别名一起累计', () => {
  const seen = characterSeen([{ id: 1, name: '李剑', aliases: ['阿剑'] }], [ch(1, '阿剑抬头。李剑点头。')])
  assert.equal(seen.get(1)!.hitCount, 2)
  assert.equal(seen.get(1)!.firstSeen, 1)
})

test('别名是正名的一部分时只留长的：一次出现不数成两次', () => {
  const seen = characterSeen([{ id: 1, name: '青云宗', aliases: ['青云'] }], [ch(1, '青云宗的人来了。')])
  assert.equal(seen.get(1)!.hitCount, 1)
})

test('被更长的命中盖住的短名不计：有人叫「沈砚之」，另一个「沈砚」不该白得引用', () => {
  const seen = characterSeen(
    [
      { id: 1, name: '沈砚' },
      { id: 2, name: '沈砚之' },
    ],
    [ch(1, '沈砚之站在门口。')],
  )
  assert.equal(seen.has(1), false)
  assert.equal(seen.get(2)!.hitCount, 1)
})

test('正文未出现：Map 里没有这个人，unseenCharacters 能点出来', () => {
  const chars = [
    { id: 1, name: '沈砚' },
    { id: 2, name: '顾长风' },
  ]
  const seen = characterSeen(chars, [ch(1, '沈砚点头。')])
  assert.equal(seen.has(2), false)
  assert.deepEqual(
    unseenCharacters(chars, seen).map((c) => c.name),
    ['顾长风'],
  )
})

test('章节乱序也按 index 算首现末现；空章节跳过', () => {
  const seen = characterSeen(
    [{ id: 1, name: '沈砚' }],
    [ch(3, '沈砚。'), ch(1, ''), ch(2, '沈砚。'), { index: 4, content: '   ' }],
  )
  const hit = seen.get(1)!
  assert.equal(hit.firstSeen, 2)
  assert.equal(hit.lastSeen, 3)
  assert.equal(hit.hitCount, 2)
})

test('依据句截到 60 字，且是首现那一句', () => {
  const filler = '前面还有很长的一句话。'.repeat(6)
  const seen = characterSeen([{ id: 1, name: '沈砚' }], [ch(1, `${filler}沈砚终于开口了。后面还有一句。`)])
  const hit = seen.get(1)!
  assert.ok(hit.evidence.includes('沈砚'))
  assert.ok(hit.evidence.length <= 61, `依据句过长：${hit.evidence.length}`)
})

test('两个人共用一个别名：都记一次（各算各的引用）', () => {
  const seen = characterSeen(
    [
      { id: 1, name: '顾长风', aliases: ['顾兄'] },
      { id: 2, name: '顾长河', aliases: ['顾兄'] },
    ],
    [ch(1, '顾兄来了。')],
  )
  assert.equal(seen.get(1)!.hitCount, 1)
  assert.equal(seen.get(2)!.hitCount, 1)
})

test('没 id 或没名字的人不进索引（不崩、不误配）', () => {
  const seen = characterSeen([{ name: '无名无 id' }, { id: 9, name: '' }], [ch(1, '随便谁来了。')])
  assert.equal(seen.size, 0)
})
