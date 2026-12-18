import type { ChapterRow, ID } from '../db/types'
import { normalizeStatus } from './chapterStatusValue'

/**
 * 章节行数值清洗。
 *
 * 以前 `storyDay`、`wordTarget` 原生 number 直填直存：负数、小数、0、非数字都能落库。
 * `storyDay` 参与时间线倒序校验，脏天数会误报 / 漏报；`wordTarget` 是字数偏离的分母，
 * 0 或负数让偏离计算失真。读取侧与入库前都过这一道，口径对齐大纲页 `sanitizeVolumeRow`。
 */

/** 合法故事天：有限、整数、≥0；否则 null（视为未标时间）。空串 / null 不当 0 */
export function safeStoryDay(v: unknown): number | null {
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) && Number.isInteger(n) && n >= 0 ? n : null
}

/** 合法目标字数：有限、正数、整数；否则回兜底值。空串 / null 不当 0 */
export function safeWordTarget(v: unknown, fallback: number): number {
  if (v == null || v === '') return fallback
  const n = Number(v)
  return Number.isFinite(n) && Number.isInteger(n) && n > 0 ? n : fallback
}

const safeStr = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v))

const safeIdList = (v: unknown): ID[] =>
  Array.isArray(v)
    ? v.map((x) => Number(x)).filter((x) => Number.isFinite(x) && Number.isInteger(x))
    : []

/**
 * 旧库 / 坏记录兜底：把任意一条章节记录补成字段类型安全的 ChapterRow。
 * 缺字段回默认、类型异常回空 / null，避免读取时时间线比较、字数偏离分母直接崩。
 * 不改正文合法记录；读取路径与导入落库前都可过这一道。
 */
export function sanitizeChapterRow(raw: unknown, fallbackWordTarget: number): ChapterRow {
  const r = (raw ?? {}) as Record<string, unknown>
  const idx = Number(r.index)
  return {
    id: typeof r.id === 'number' ? r.id : undefined,
    gid: typeof r.gid === 'string' && r.gid ? r.gid : undefined,
    projectId: typeof r.projectId === 'number' ? r.projectId : 0,
    index: Number.isFinite(idx) ? idx : 0,
    title: safeStr(r.title),
    goal: safeStr(r.goal),
    conflict: safeStr(r.conflict),
    hookType: safeStr(r.hookType),
    pleasureType: safeStr(r.pleasureType),
    characterIds: safeIdList(r.characterIds),
    tags: Array.isArray(r.tags) ? r.tags.filter((x): x is string => typeof x === 'string') : [],
    sideLine: safeStr(r.sideLine),
    viewpoint: safeStr(r.viewpoint),
    wordTarget: safeWordTarget(r.wordTarget, fallbackWordTarget),
    content: safeStr(r.content),
    status: normalizeStatus(r.status),
    writtenAt: typeof r.writtenAt === 'number' ? r.writtenAt : undefined,
    storyDay: safeStoryDay(r.storyDay),
    createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
    updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : Date.now(),
  }
}
