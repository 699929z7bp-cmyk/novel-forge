import {
  db,
  chapterMetaDirtyState,
  clearChapterMetaDirty,
  type ChapterMetaDirtyState,
} from './db'
import type { ChapterBrief, ChapterMetaRow, ChapterRow } from './types'
import { chapterSignals } from '../lib/textSignals'
import { countWords } from '../lib/rules'

/**
 * 数据访问的第一层：页面不再各自拼 db.x.where(...)。
 *
 * 这一版把「目录」和「正文」拆开读：
 * - 目录只需要 index / 标题 / 状态 / 字数，走 chapterMeta 投影；
 * - 正文只要当前这一章，走 db.chapters.get(id)。
 * 原来正文页一句 chaptersOf() 就把全书正文（百万字）搬进内存，落一次库重读一遍，
 * 这是「越写越卡」的根。
 */

/** 单本书的行本身 */
export const projectById = (projectId: number) => db.projects.get(projectId)

/** 一本书的全部章节（含正文）。只在确实需要正文的地方用；正文页不再用它。 */
export const chaptersOf = (projectId: number) => db.chapters.where('projectId').equals(projectId).toArray()

/** 把一行章节折成投影行。只有这里算字数、取正文取样，别处一律读投影。 */
const rowOfChapter = (c: ChapterRow, projectId: number): ChapterMetaRow => {
  const content = c.content ?? ''
  return {
    projectId,
    chapterId: c.id ?? 0,
    index: c.index,
    title: c.title ?? '',
    status: c.status,
    wordCount: countWords(content),
    wordTarget: c.wordTarget ?? 0,
    writtenAt: c.writtenAt ?? 0,
    pleasureType: c.pleasureType ?? '',
    hookType: c.hookType ?? '',
    signals: chapterSignals(content),
    updatedAt: c.updatedAt ?? Date.now(),
  }
}

const metaOfRow = (r: ChapterMetaRow): ChapterBrief => ({
  chapterId: r.chapterId,
  index: r.index,
  title: r.title ?? '',
  status: r.status ?? 'draft',
  wordCount: r.wordCount ?? 0,
  wordTarget: r.wordTarget ?? 0,
  writtenAt: r.writtenAt ?? 0,
  updatedAt: r.updatedAt ?? 0,
  pleasureType: r.pleasureType,
  hookType: r.hookType,
  signals: r.signals,
})

const briefCache = new Map<number, ChapterBrief[]>()

const sameBrief = (a: ChapterBrief, b: ChapterBrief): boolean =>
  a.chapterId === b.chapterId &&
  a.index === b.index &&
  a.title === b.title &&
  a.status === b.status &&
  a.wordCount === b.wordCount &&
  a.wordTarget === b.wordTarget &&
  a.writtenAt === b.writtenAt &&
  a.updatedAt === b.updatedAt &&
  a.pleasureType === b.pleasureType &&
  a.hookType === b.hookType &&
  a.signals?.words === b.signals?.words &&
  a.signals?.sentences === b.signals?.sentences &&
  a.signals?.avgSentence === b.signals?.avgSentence &&
  a.signals?.dePer100 === b.signals?.dePer100 &&
  a.signals?.first === b.signals?.first &&
  a.signals?.third === b.signals?.third

/**
 * 行对象复用：值没变就还回上一次那个对象。
 * 目录行是 memo 的，靠引用稳定才能跳过「没改的那 1499 行」。
 * 只做「同位置 + 同 chapterId」的替换，章节增删时自然退化成全新建。
 */
const metaRowsOf = (projectId: number, rows: ChapterMetaRow[]): ChapterBrief[] => {
  const next = [...rows].sort((a, b) => a.index - b.index).map(metaOfRow)
  const prev = briefCache.get(projectId)
  if (prev && prev.length === next.length) {
    for (let i = 0; i < next.length; i++) {
      if (prev[i].chapterId === next[i].chapterId && sameBrief(prev[i], next[i])) next[i] = prev[i]
    }
  }
  briefCache.set(projectId, next)
  return next
}

/** 全量扫描：只在「投影表还是空的」或「不知道哪几章变了」时走一次 */
const scanChapterMeta = async (projectId: number): Promise<ChapterMetaRow[]> => {
  const rows: ChapterMetaRow[] = []
  await db.chapters
    .where('projectId')
    .equals(projectId)
    .each((c) => {
      rows.push(rowOfChapter(c as ChapterRow, projectId))
    })
  return rows.sort((a, b) => a.index - b.index)
}

/* liveQuery 里不能开写事务：脏时先在内存里合成结果返回，
   落库推到定时器里（那时读事务已结束）。同一本书同一时间只排一次。 */

type Work = {
  replace: boolean
  ups: Map<number, ChapterMetaRow>
  del: Set<number>
  token: string | null
}

const pendingWork = new Map<number, Work>()
const scheduled = new Set<number>()

const enqueue = (projectId: number, token: string | null, patch: { replace?: boolean; ups?: ChapterMetaRow[]; del?: number[] }) => {
  const prev = pendingWork.get(projectId)
  const work: Work = prev ?? { replace: false, ups: new Map(), del: new Set(), token }
  if (patch.replace) {
    work.replace = true
    work.ups = new Map()
    work.del = new Set()
  }
  for (const r of patch.ups ?? []) work.ups.set(r.chapterId, r)
  for (const id of patch.del ?? []) work.del.add(id)
  work.token = token
  pendingWork.set(projectId, work)
  if (scheduled.has(projectId)) return
  scheduled.add(projectId)
  setTimeout(() => {
    scheduled.delete(projectId)
    const w = pendingWork.get(projectId)
    pendingWork.delete(projectId)
    if (!w) return
    void (async () => {
      try {
        await db.transaction('rw', db.chapterMeta, async () => {
          if (w.replace) {
            await db.chapterMeta.where('projectId').equals(projectId).delete()
            const all = [...w.ups.values()]
            if (all.length) await db.chapterMeta.bulkPut(all)
            return
          }
          const ups = [...w.ups.values()]
          if (ups.length) await db.chapterMeta.bulkPut(ups)
          const del = [...w.del]
          if (del.length) {
            await db.chapterMeta
              .where('[projectId+chapterId]')
              .anyOf(del.map((id) => [projectId, id]))
              .delete()
          }
        })
        clearChapterMetaDirty(projectId, w.token)
      } catch (e) {
        // 写失败不影响这次读数（页面已经拿到新值），但必须留痕，否则「字数不刷新」查不出来
        console.warn('[chapterMeta] 投影落库失败', e)
      }
    })()
  }, 0)
}

/** 整本重建投影（导出/维护用；正文页不再主动调它） */
export async function rebuildChapterMeta(projectId: number): Promise<ChapterBrief[]> {
  const token = chapterMetaDirtyState(projectId)?.token ?? null
  const rows = await scanChapterMeta(projectId)
  await db.transaction('rw', db.chapterMeta, async () => {
    await db.chapterMeta.where('projectId').equals(projectId).delete()
    if (rows.length) await db.chapterMeta.bulkPut(rows)
  })
  if (token) clearChapterMetaDirty(projectId, token)
  return metaRowsOf(projectId, rows)
}

/**
 * 一本书的「章节目录」：index / 标题 / 状态 / 字数 / 爽点 / 钩子 + 正文取样数。
 *
 * 稳定态：只读投影表，不碰正文。
 * 有改动：内存里记着「哪几章被改过」，只 bulkGet 那几行重算；跨窗口/刷新拿不到 id 时退回全量扫一次。
 */
export const chapterMetaOf = async (projectId: number): Promise<ChapterBrief[]> => {
  const cached = (await db.chapterMeta.where('projectId').equals(projectId).toArray()) as ChapterMetaRow[]
  const dirty: ChapterMetaDirtyState | null = chapterMetaDirtyState(projectId)

  if (!dirty && cached.length) {
    // 稳定态也得「订阅」正文表：只 count（走 projectId 索引，不反序列化正文），
    // 否则 liveQuery 的依赖里没有 chapters，改完字目录字数不会跟着变。
    await db.chapters.where('projectId').equals(projectId).count()
    return metaRowsOf(projectId, cached)
  }

  // 表是空的（新书、刚升级、或投影被清过）：必须扫全量一次，并且要把结果落下来，
  // 否则每次进来都全量扫 —— 百万字库第一屏就是几秒的白屏。
  if (!cached.length) {
    const rows = await scanChapterMeta(projectId)
    enqueue(projectId, dirty?.token ?? null, { replace: true, ups: rows })
    return metaRowsOf(projectId, rows)
  }

  // 知道有改动但不知道是哪几章（别的窗口改的 / 刷新后残留标记）：全量重建
  if (!dirty || dirty.ids === null) {
    const rows = await scanChapterMeta(projectId)
    if (dirty) enqueue(projectId, dirty.token, { replace: true, ups: rows })
    return metaRowsOf(projectId, rows)
  }

  // 精确增量：只把改过的那几章读出来
  const ids = dirty.ids
  const got = await db.chapters.bulkGet(ids)
  const ups: ChapterMetaRow[] = []
  const del: number[] = []
  for (let i = 0; i < ids.length; i++) {
    const c = got[i] as ChapterRow | undefined
    if (!c || c.projectId !== projectId || c.id == null) {
      del.push(ids[i])
      continue
    }
    ups.push(rowOfChapter(c, projectId))
  }

  const byId = new Map<number, ChapterMetaRow>()
  for (const r of cached) byId.set(r.chapterId, r)
  /* 增量写必须沿用旧行的主键：`&[projectId+chapterId]` 是唯一索引，
     不带 id 的 bulkPut 会当成新行插入，直接撞唯一约束 —— 表现就是「投影永远不更新」。 */
  for (const r of ups) {
    const old = byId.get(r.chapterId)
    if (old?.id != null) r.id = old.id
    byId.set(r.chapterId, r)
  }
  for (const id of del) byId.delete(id)

  enqueue(projectId, dirty.token, { ups, del })
  return metaRowsOf(projectId, [...byId.values()])
}

/**
 * 项目列表：最近写作的在前；软删（进回收站）的统一不在这里露面。
 *
 * 不再拿 `project.updatedAt` 排：那个字段每次自动保存都会 bump，改个标签、
 * 改个存稿字数也会把书顶到最前，「最近动过」就失真了。这里只看章节的
 * `writtenAt`（真正动笔）优先，没写过正文时退回章节 `updatedAt`；没有章节的新书用创建时间兜底。
 */
export const projectsByRecent = async () => {
  const [rows, chapters] = await Promise.all([db.projects.toArray(), db.chapters.toArray()])
  const lastWrite = new Map<number, number>()
  for (const c of chapters) {
    // 优先真实动笔时间；只在从没写过正文时退回章节行的更新时间
    const at = c.writtenAt || c.updatedAt || 0
    if (at > (lastWrite.get(c.projectId) ?? 0)) lastWrite.set(c.projectId, at)
  }
  const recent = (p: (typeof rows)[number]) => Math.max(lastWrite.get(p.id!) ?? 0, p.createdAt)
  return rows.filter((p) => !p.deletedAt).sort((a, b) => recent(b) - recent(a))
}
