import { db, markChapterMetaDirty, markRefsDirty } from '../db/db'
import type { ChapterRow, ID } from '../db/types'
import { reorderChapters } from './renumber'
import { takeSnapshot } from './snapshots'
import { trashChapter } from './trash'

/**
 * 章级操作：拆章 / 合章 / 上下移。
 *
 * 为什么放在 lib 而不是页面里：这三件事都会动 chapters.index，而 index 是全库唯一的跨表锚
 * （卷区间、伏笔埋收章、追读表、人物首现、年表、素材引用）。页面里手写必然漏搬一处，
 * 所以一律走 reorderChapters，让重排逻辑只有一份。
 *
 * 拆/合都不做「静默」：拆之前留全文快照，合之前两章各自留快照，并写回收站。
 * 理由是这两个动作在正文上是不可逆的（拆错了要手工把字搬回去），
 * 而作者对「我的字去哪了」的容忍度是零。
 */

/** 在 offset 处切一刀；两侧都得有字，否则不算一个分章点 */
export function splitAt(content: string, offset: number): { head: string; tail: string } | null {
  if (!Number.isFinite(offset)) return null
  const at = Math.max(0, Math.min(content.length, Math.floor(offset)))
  const head = content.slice(0, at).replace(/\s+$/, '')
  const tail = content.slice(at).replace(/^\s+/, '')
  if (!head.trim() || !tail.trim()) return null
  return { head, tail }
}

/** 合章：中间空一行，别把两章的末句和首句粘成一个病句 */
export function joinBody(a: string, b: string): string {
  const left = (a ?? '').replace(/\s+$/, '')
  const right = (b ?? '').replace(/^\s+/, '')
  if (!left) return right
  if (!right) return left
  return left + '\n\n' + right
}

/** 把一个 id 上移/下移一位；到头了就原样返回（不循环，避免手滑把末章转到第一章） */
export function moveOrder(ids: ID[], id: ID, dir: -1 | 1): ID[] {
  const at = ids.indexOf(id)
  if (at < 0) return ids
  const to = at + dir
  if (to < 0 || to >= ids.length) return ids
  const next = ids.slice()
  next[at] = ids[to]
  next[to] = id
  return next
}

async function orderedIdsOf(projectId: ID): Promise<ID[]> {
  const rows = await db.chapters.where('projectId').equals(projectId).toArray()
  return rows
    .filter((r) => r.id != null)
    .sort((a, b) => a.index - b.index)
    .map((r) => r.id!)
}

/** 新章的其余字段照抄本章：同一卷、同一视角、同一目标字数，作者不用再填一遍 */
function siblingRow(chapter: ChapterRow, content: string, index: number): ChapterRow {
  const t = Date.now()
  return {
    projectId: chapter.projectId,
    index,
    title: '',
    goal: '',
    conflict: '',
    hookType: '',
    pleasureType: '',
    characterIds: [],
    wordTarget: chapter.wordTarget,
    content,
    status: 'draft',
    storyDay: null,
    viewpoint: chapter.viewpoint,
    createdAt: t,
    updatedAt: t,
  } as ChapterRow
}

export interface ChapterOpResult {
  ok: boolean
  message: string
  /** 拆章新建出来的章 id / 合章后留下的章 id */
  chapterId?: ID
  /** 操作后这一章落在第几章 */
  index?: number
}

export async function splitChapter(chapter: ChapterRow, offset: number): Promise<ChapterOpResult> {
  if (chapter.id == null) return { ok: false, message: '这一章还没落库，先保存一次' }
  const parts = splitAt(chapter.content ?? '', offset)
  if (!parts) return { ok: false, message: '光标前面或后面是空的，先选一个真正的分章点' }
  await takeSnapshot(chapter, chapter.content ?? '', '拆章前')
  let newId: ID | undefined
  await db.transaction('rw', db.chapters, async () => {
    await db.chapters.update(chapter.id!, { content: parts.head, updatedAt: Date.now() })
    newId = await db.chapters.add(siblingRow(chapter, parts.tail, chapter.index))
  })
  const ids = await orderedIdsOf(chapter.projectId)
  const at = ids.indexOf(chapter.id)
  const ordered = at < 0 ? ids : [...ids.slice(0, at + 1), newId!, ...ids.slice(at + 1)]
  const res = await reorderChapters(chapter.projectId, ordered)
  markChapterMetaDirty(chapter.projectId)
  markRefsDirty(chapter.projectId)
  const index = (await db.chapters.get(newId!))?.index
  return {
    ok: true,
    message: res.warnings.length
      ? `已拆成两章。${res.warnings.join('；')}` + '。要退回：右侧历史里有拆之前那一版'
      : '已拆成两章，后半段是新章；要退回：右侧历史里有拆之前那一版',
    chapterId: newId,
    index,
  }
}

export async function mergeWithNext(chapter: ChapterRow): Promise<ChapterOpResult> {
  if (chapter.id == null) return { ok: false, message: '这一章还没落库' }
  const rows = await db.chapters.where('projectId').equals(chapter.projectId).toArray()
  const next = rows
    .filter((r) => r.index > chapter.index)
    .sort((a, b) => a.index - b.index)[0]
  if (!next || next.id == null) return { ok: false, message: '这已经是最后一章，后面没有可合的章' }
  await takeSnapshot(chapter, chapter.content ?? '', '合章前（本章）')
  await takeSnapshot(next, next.content ?? '', '合章前（下一章）')
  const merged = joinBody(chapter.content ?? '', next.content ?? '')
  await db.chapters.update(chapter.id, { content: merged, updatedAt: Date.now() })
  // 下一章进回收站（7 天可捞），不是真删
  await trashChapter(next.id)
  const ids = await orderedIdsOf(chapter.projectId)
  const res = await reorderChapters(chapter.projectId, ids)
  markChapterMetaDirty(chapter.projectId)
  markRefsDirty(chapter.projectId)
  const index = (await db.chapters.get(chapter.id))?.index
  return {
    ok: true,
    message: res.warnings.length
      ? `已合并第 ${next.index} 章（在回收站可以找回）。${res.warnings.join('；')}`
      : `已合并第 ${next.index} 章，原章在回收站留了 7 天`,
    chapterId: chapter.id,
    index,
  }
}

export async function moveChapter(chapter: ChapterRow, dir: -1 | 1): Promise<ChapterOpResult> {
  if (chapter.id == null) return { ok: false, message: '这一章还没落库' }
  const ids = await orderedIdsOf(chapter.projectId)
  const ordered = moveOrder(ids, chapter.id, dir)
  if (ordered === ids) return { ok: false, message: dir < 0 ? '已经是第一章' : '已经是最后一章' }
  const res = await reorderChapters(chapter.projectId, ordered)
  markChapterMetaDirty(chapter.projectId)
  markRefsDirty(chapter.projectId)
  const index = (await db.chapters.get(chapter.id))?.index
  return {
    ok: true,
    message: res.warnings.length
      ? `已${dir < 0 ? '上移' : '下移'}到第 ${index} 章。${res.warnings.join('；')}`
      : `已${dir < 0 ? '上移' : '下移'}到第 ${index} 章`,
    chapterId: chapter.id,
    index,
  }
}
