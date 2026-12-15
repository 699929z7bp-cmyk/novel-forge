import { db, chapterMetaDirtyToken, clearChapterMetaDirty } from './db'
import type { ChapterMeta, ChapterMetaRow } from './types'
import { chapterSignals } from '../lib/textSignals'

/**
 * 数据访问的第一层：页面不再各自拼 db.x.where(...)。
 * 这一批只收最重复的三个读法（同一行被抄了 3–9 遍），其余直查按批次再收，
 * 免得一次大搬迁把 22 张表和 14 条路由一起搭进去。
 */

/** 单本书的行本身 */
export const projectById = (projectId: number) => db.projects.get(projectId)

/** 一本书的全部章节：顺序交给页面自己按 index 排 */
export const chaptersOf = (projectId: number) => db.chapters.where('projectId').equals(projectId).toArray()

const metaOfRow = (r: ChapterMetaRow): ChapterMeta => ({
  index: r.index,
  pleasureType: r.pleasureType,
  hookType: r.hookType,
  signals: r.signals,
})

const metaRowsOf = (chapters: ChapterMetaRow[]): ChapterMeta[] =>
  chapters.sort((a, b) => a.index - b.index).map(metaOfRow)

const scanChapterMeta = async (projectId: number): Promise<ChapterMetaRow[]> => {
  const rows: ChapterMetaRow[] = []
  await db.chapters
    .where('projectId')
    .equals(projectId)
    .each((c) => {
      rows.push({
        projectId,
        chapterId: c.id ?? 0,
        index: c.index,
        pleasureType: c.pleasureType,
        hookType: c.hookType,
        signals: chapterSignals(c.content ?? ''),
        updatedAt: c.updatedAt ?? Date.now(),
      })
    })
  return rows.sort((a, b) => a.index - b.index)
}

/**
 * 整本重建投影：只有章改动后的第一次查询才会走到这里。
 * 读 chapters 一次、把正文取样成 6 个数字、写回 chapterMeta，之后方向统计只读投影。
 */
export async function rebuildChapterMeta(projectId: number): Promise<ChapterMeta[]> {
  const token = chapterMetaDirtyToken(projectId)
  const rows = await scanChapterMeta(projectId)
  await db.transaction('rw', db.chapterMeta, async () => {
    await db.chapterMeta.where('projectId').equals(projectId).delete()
    if (rows.length) await db.chapterMeta.bulkPut(rows)
  })
  clearChapterMetaDirty(projectId, token)
  return rows.map(metaOfRow)
}

/* liveQuery 里不能开写事务：缓存脏时先用正文现算一次返回，
   再把重建推到定时器里（此时读事务已结束）。同一本书同一时间只排一次。 */
const pendingRebuild = new Set<number>()

const scheduleRebuild = (projectId: number): void => {
  if (pendingRebuild.has(projectId)) return
  pendingRebuild.add(projectId)
  setTimeout(() => {
    pendingRebuild.delete(projectId)
    void rebuildChapterMeta(projectId).catch(() => {
      /* 写失败不影响这次读数；下次查询会再算一遍 */
    })
  }, 0)
}

/**
 * 一本书的「章节元数据」：index / 爽点 / 钩子 + 正文取样数。
 *
 * 先读 chapterMeta 投影；章一改就由 db 的 chapters hook 标脏。
 * 稳定态只读 500 × 6 个数字，不再反复搬 150 万字符；
 * 脏的时候只在内存里现算一次，重建放到事务外，避免 liveQuery 写库报错。
 */
export const chapterMetaOf = async (projectId: number): Promise<ChapterMeta[]> => {
  const token = chapterMetaDirtyToken(projectId)
  if (token === null) {
    const cached = (await db.chapterMeta.where('projectId').equals(projectId).toArray()) as ChapterMetaRow[]
    if (cached.length) return metaRowsOf(cached)
  }
  const fresh = await scanChapterMeta(projectId)
  if (fresh.length) scheduleRebuild(projectId)
  else clearChapterMetaDirty(projectId, token)
  return fresh.map(metaOfRow)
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
