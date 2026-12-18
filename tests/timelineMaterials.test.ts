/**
 * 年表 / 素材库界面审查修复的回归用例（2026-12-18）。
 *
 * 守三件事：
 * 1. 素材删除进回收站（界面已改用 EntityList，底层 trashSetting 必须认 materials）
 * 2. 设定集导出带素材库、按类型分组、引用章进 meta
 * 3. 章号重排时素材的引用章跟着搬，跟年表同一口径
 */
import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db } from '../src/db/db'
import { trashSetting, restoreSetting } from '../src/lib/trash'
import { buildBibleDoc, loadBibleInput } from '../src/lib/export/bible'
import { reorderChapters } from '../src/lib/renumber'
import { makeChapter, makeProject } from './support'
import type { MaterialRow } from '../src/db/types'

const NOW = Date.now()
const material = (over: Partial<MaterialRow> = {}): MaterialRow => ({
  projectId: 1,
  kind: '灵感',
  title: '破钟的来历',
  content: '一口能吞灵气的破钟',
  tags: ['伏笔', '开局'],
  chapterRef: 2,
  order: 1,
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
})

test('素材删除进回收站，可原样恢复（界面不再物理删除）', async () => {
  await db.materials.clear()
  await db.settingTrash.clear()
  const id = (await db.materials.add(material())) as number
  const trashId = await trashSetting('materials', { id, projectId: 1 })
  assert.ok(trashId != null, '素材必须能进回收站')
  assert.equal(await db.materials.get(id), undefined, '原行已删')
  const entry = await db.settingTrash.get(trashId)
  assert.equal(entry?.table, 'materials')
  assert.equal((entry?.snapshot as MaterialRow).title, '破钟的来历')
  const restored = await restoreSetting(trashId)
  assert.equal(restored, 'materials')
  assert.equal((await db.materials.get(id))?.content, '一口能吞灵气的破钟')
})

test('设定集导出：素材库按类型分组，引用章与标签进 meta', () => {
  const project = makeProject()
  const doc = buildBibleDoc(
    {
      project,
      volumes: [], worldDims: [], goldenFingers: [], factions: [], characters: [],
      relations: [], terms: [], constraints: [], numericFacts: [], timeline: [],
      materials: [
        material({ kind: '桥段', title: '拍卖会', chapterRef: 12, tags: ['爽点'] }),
        material({ kind: '灵感', title: '破钟', chapterRef: null, tags: [] }),
      ],
    },
    NOW,
  )
  const sec = doc.sections.find((s) => s.id === 'materials')
  assert.ok(sec, '有素材时必须产出 materials 节')
  assert.equal(sec.title, '素材库')
  // 两种类型 → 两段 items，不混在一起
  const itemBlocks = sec.blocks.filter((b) => b.kind === 'items')
  assert.equal(itemBlocks.length, 2, '桥段 / 灵感各成一段')
  assert.ok(doc.counts.some(([k, v]) => k === '素材' && v === '2 条'))
  const allItems = itemBlocks.flatMap((b) => (b.kind === 'items' ? b.items : []))
  const auction = allItems.find((i) => i.title === '拍卖会')
  assert.ok(auction)
  assert.ok(String(auction.meta).includes('第 12 章引用'))
  assert.ok(String(auction.meta).includes('爽点'))
})

test('设定集导出：没有素材时不产出 materials 节（老调用方不传也不报错）', () => {
  const doc = buildBibleDoc(
    {
      project: makeProject(),
      volumes: [], worldDims: [], goldenFingers: [], factions: [], characters: [],
      relations: [], terms: [], constraints: [], numericFacts: [], timeline: [],
    },
    NOW,
  )
  assert.equal(doc.sections.find((s) => s.id === 'materials'), undefined)
  assert.ok(doc.counts.some(([k, v]) => k === '素材' && v === '0 条'))
})

test('loadBibleInput 读库时带上素材', async () => {
  await db.projects.clear()
  await db.materials.clear()
  const pid = (await db.projects.add(makeProject())) as number
  await db.materials.add(material({ projectId: pid, title: '读库素材' }))
  const input = await loadBibleInput(pid)
  assert.ok(input)
  assert.equal(input.materials?.length, 1)
  assert.equal(input.materials?.[0].title, '读库素材')
})

test('章号重排：素材引用章跟着搬，认不出的章号原样留着', async () => {
  await db.projects.clear()
  await db.materials.clear()
  await db.chapters.clear()
  const pid = (await db.projects.add(makeProject())) as number
  const c1 = (await db.chapters.add(makeChapter(pid, { index: 1 }))) as number
  const c2 = (await db.chapters.add(makeChapter(pid, { index: 2 }))) as number
  const c3 = (await db.chapters.add(makeChapter(pid, { index: 3 }))) as number
  const moved = (await db.materials.add(material({ projectId: pid, chapterRef: 2, title: '跟搬' }))) as number
  const dangling = (await db.materials.add(material({ projectId: pid, chapterRef: 99, title: '悬空', order: 2 }))) as number

  // 第 3 章拖到最前：原 1→2、2→3、3→1
  await reorderChapters(pid, [c3, c1, c2])
  assert.equal((await db.materials.get(moved))?.chapterRef, 3, '原第 2 章的引用搬到第 3 章')
  assert.equal((await db.materials.get(dangling))?.chapterRef, 99, '删掉的章号不抹成空')
})
