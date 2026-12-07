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

/** 项目列表：最近改动的在前 */
export const projectsByRecent = () => db.projects.orderBy('updatedAt').reverse().toArray()
