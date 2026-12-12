import { db } from './db'

/**
 * 数据访问的第一层：页面不再各自拼 db.x.where(...)。
 * 这一批只收最重复的三个读法（同一行被抄了 3–9 遍），其余直查按批次再收，
 * 免得一次大搬迁把 22 张表和 14 条路由一起搭进去。
 */

/** 单本书的行本身 */
export const projectById = (projectId: number) => db.projects.get(projectId)

/** 一本书的全部章节：顺序交给页面自己按 index 排 */
export const chaptersOf = (projectId: number) => db.chapters.where('projectId').equals(projectId).toArray()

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
