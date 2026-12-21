import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db, markRefsDirty, now, refsDirty } from '../src/db/db'
import {
  buildAutomaton,
  countMatches,
  ensureSettingRefs,
  patternsFrom,
  rebuildSettingRefs,
  refsMapOf,
  refsOf,
  resetRefsInflight,
  summarize,
  wordsOf,
} from '../src/lib/settingIndex'
import { makeChapter, makeProject } from './support'

/* ---------------- 纯函数：自动机 ---------------- */

test('AC：一个词出现两次算两次', () => {
  const nodes = buildAutomaton([{ key: 'terms:1', word: '青云宗' }])
  const hits = countMatches(nodes, '青云宗的人来了，青云宗的规矩不能破')
  assert.equal(hits.get('terms:1'), 2)
})

test('AC：短词被更长的词整段盖住时不计（跨条目子串不再虚增引用）', () => {
  const nodes = buildAutomaton([
    { key: 'terms:1', word: '青云' },
    { key: 'terms:2', word: '青云宗' },
  ])
  // 「青云宗」里那两个字不算「青云」的一次出现
  const covered = countMatches(nodes, '青云宗')
  assert.equal(covered.get('terms:1') ?? 0, 0)
  assert.equal(covered.get('terms:2'), 1)
  // 长词不在场时，短词照常算
  assert.equal(countMatches(nodes, '青云里的人').get('terms:1'), 1)
  // 一个长词 + 一个独立短词：各算一次
  const mixed = countMatches(nodes, '青云宗的人从青云里来')
  assert.equal(mixed.get('terms:1'), 1)
  assert.equal(mixed.get('terms:2'), 1)
})

test('AC：夹在长词中间的短词也不计（后一个位置被覆盖）', () => {
  const nodes = buildAutomaton([
    { key: 'terms:1', word: '江新' },
    { key: 'terms:2', word: '临江新村' },
  ])
  const hits = countMatches(nodes, '临江新村到了')
  assert.equal(hits.get('terms:1') ?? 0, 0)
  assert.equal(hits.get('terms:2'), 1)
})

test('AC：失败指针跨词生效（前面扫过的半截不会漏）', () => {
  const nodes = buildAutomaton([
    { key: 'a', word: 'abc' },
    { key: 'b', word: 'bcde' },
  ])
  const hits = countMatches(nodes, 'xabcde')
  assert.equal(hits.get('a'), 1)
  assert.equal(hits.get('b'), 1)
})

test('AC：同一段重叠的两个词各算一次（谁也没盖住谁）', () => {
  const nodes = buildAutomaton([
    { key: 'a', word: 'abc' },
    { key: 'b', word: 'bcde' },
  ])
  const hits = countMatches(nodes, 'abcde')
  assert.equal(hits.get('a'), 1)
  assert.equal(hits.get('b'), 1)
})

test('AC：空文本与无命中都返回空表', () => {
  const nodes = buildAutomaton([{ key: 'a', word: '青云' }])
  assert.equal(countMatches(nodes, '').size, 0)
  assert.equal(countMatches(nodes, '别的话').size, 0)
})

/* ---------------- 纯函数：词表 ---------------- */

test('词表：别名是正名的子串时只留长的，避免重复计数', () => {
  assert.deepEqual(wordsOf('青云宗', ['青云']), ['青云宗'])
  assert.deepEqual(wordsOf('青云宗', ['青云门']), ['青云宗', '青云门'])
})

test('词表：空别名、重复正名都清掉', () => {
  assert.deepEqual(wordsOf('李剑', ['', '  ', '李剑', '剑哥']), ['李剑', '剑哥'])
})

test('同一个词挂两个来源（名词 + 势力同名）：两边都计数，不互相吞', () => {
  // 第 10 批 #13 顺手修掉的真 bug：以前按「起点升序、同起点先长后短」扫，
  // 同长度不同 key 的命中会被前一条的 reach 判成「被盖住」，后注册的那张表永远是 0 引。
  const pats = patternsFrom({
    terms: [{ id: 1, name: '青云宗' }],
    factions: [{ id: 1, name: '青云宗' }],
  })
  const nodes = buildAutomaton(pats.flatMap((p) => p.words.map((w) => ({ key: p.key, word: w }))))
  const hits = countMatches(nodes, '青云宗的人来了，青云宗说了算。')
  assert.equal(hits.get('terms:1'), 2)
  assert.equal(hits.get('factions:1'), 2)
})

test('同一个词两个来源时，短词仍被长词整段盖住（两种规则不打架）', () => {
  const pats = patternsFrom({
    terms: [{ id: 1, name: '青云宗' }],
    factions: [{ id: 2, name: '青云' }],
  })
  const nodes = buildAutomaton(pats.flatMap((p) => p.words.map((w) => ({ key: p.key, word: w }))))
  const hits = countMatches(nodes, '青云宗的人来了。')
  assert.equal(hits.get('terms:1'), 1)
  assert.equal(hits.get('factions:2'), undefined)
})

test('pattern：没 id 或没名字的行不进索引', () => {
  const p = patternsFrom({
    terms: [
      { id: 1, name: '青云宗', aliases: ['青云'] },
      { name: '没 id 的' },
      { id: 3, name: '   ' },
    ],
  })
  assert.equal(p.length, 1)
  assert.equal(p[0].key, 'terms:1')
  assert.deepEqual(p[0].words, ['青云宗'])
})

test('summarize：章数 / 总次数 / 首现章按章号排', () => {
  const rows = [
    { projectId: 1, sourceTable: 'terms', sourceId: 1, sourceName: 'x', chapterId: 30, chapterIndex: 3, count: 2, createdAt: 0, updatedAt: 0 },
    { projectId: 1, sourceTable: 'terms', sourceId: 1, sourceName: 'x', chapterId: 10, chapterIndex: 1, count: 5, createdAt: 0, updatedAt: 0 },
  ]
  const s = summarize(rows)
  assert.equal(s.chapters, 2)
  assert.equal(s.total, 7)
  assert.equal(s.firstIndex, 1)
  assert.deepEqual(
    s.hits.map((h) => h.chapterIndex),
    [1, 3],
  )
})

/* ---------------- 落库：重建与单飞 ---------------- */

test('重建：把 6 张表的名字扫进 settingRefs，正名和别名都算', async () => {
  const pid = (await db.projects.add(makeProject())) as number
  await db.chapters.bulkAdd([
    makeChapter(pid, { index: 1, content: '李剑进了青云宗，抬头看见青云宗的山门' }),
    makeChapter(pid, { index: 2, content: '这一章没提到任何设定' }),
    makeChapter(pid, { index: 3, content: '青云宗的规矩，李剑记得' }),
  ])
  const tid = (await db.terms.add({
    projectId: pid,
    name: '青云宗',
    type: '组织',
    definition: '东域第一大宗',
    firstChapter: 1,
    aliases: ['青云'],
    createdAt: now(),
    updatedAt: now(),
  })) as number
  const cid = (await db.characters.add({
    projectId: pid,
    name: '李剑',
    aliases: ['剑哥'],
    role: '主角',
    want: '',
    obstacle: '',
    relationCurve: '',
    firstChapter: 1,
    createdAt: now(),
    updatedAt: now(),
  })) as number

  const n = await rebuildSettingRefs(pid)
  assert.ok(n >= 3, `应写入至少 3 行，实际 ${n}`)

  const termRefs = await refsOf(pid, 'terms', tid)
  assert.equal(termRefs.chapters, 2)
  assert.equal(termRefs.total, 3)
  assert.equal(termRefs.firstIndex, 1)

  const charRefs = await refsOf(pid, 'characters', cid)
  assert.equal(charRefs.chapters, 2)

  const map = await refsMapOf(pid, 'terms')
  assert.equal(map.get(tid)?.firstIndex, 1)

  await db.projects.delete(pid)
  await db.chapters.where('projectId').equals(pid).delete()
  await db.terms.where('projectId').equals(pid).delete()
  await db.characters.where('projectId').equals(pid).delete()
  await db.settingRefs.where('projectId').equals(pid).delete()
})

test('脏标记：设定一改就脏，重建后清掉；不脏且已建过就不重扫', async () => {
  const pid = (await db.projects.add(makeProject())) as number
  await db.chapters.add(makeChapter(pid, { index: 1, content: '青云宗' }))
  await db.terms.add({
    projectId: pid,
    name: '青云宗',
    type: '组织',
    definition: '',
    firstChapter: null,
    createdAt: now(),
    updatedAt: now(),
  })
  resetRefsInflight()

  await ensureSettingRefs(pid)
  assert.equal(refsDirty(pid), false, '重建后不脏')
  const built = await db.settingRefs.where('projectId').equals(pid).count()
  assert.ok(built > 0)

  markRefsDirty(pid)
  assert.equal(refsDirty(pid), true)
  await ensureSettingRefs(pid)
  assert.equal(refsDirty(pid), false, '再进一次已重建')

  // 改设定名 → 钩子标脏
  const tid = (await db.terms.add({
    projectId: pid,
    name: '旧名',
    type: '地名',
    definition: '',
    firstChapter: null,
    createdAt: now(),
    updatedAt: now(),
  })) as number
  assert.equal(refsDirty(pid), true, '新增设定会标脏')
  await db.terms.update(tid, { name: '新名' })
  assert.equal(refsDirty(pid), true, '改名也会标脏')

  await db.settingRefs.where('projectId').equals(pid).delete()
  await db.chapters.where('projectId').equals(pid).delete()
  await db.terms.where('projectId').equals(pid).delete()
  await db.projects.delete(pid)
})
