/**
 * 细纲页结构操作撤销栈（跨刷新持久化，localStorage；不入库、不随备份同步）。
 *
 * 覆盖：新增 / 插入 / 克隆 / 批量插 / 批量改 / 移动（含跨卷）。字段级单章保存不进撤销栈
 * （防抖落库、量大）；删除走回收站，7 天内可恢复，也不进这层栈。
 *
 * 早期版本 undo 是闭包函数，无法序列化，刷新即失效。v2 起把每次操作拆成「可序列化命令」，
 * 落 localStorage；执行由页面侧根据命令重建 db 调用（见 ChapterPlanPage 的 runUndo）。
 */

import type { ID, ChapterStatus, ChapterRow } from '../db/types'
import { sanitizeChapterRow } from './chapterSanitize'

/** 单步撤销命令 —— 全部是纯数据，JSON 可无损往返 */
export type UndoStep =
  /** 删除这些 id 的章（新增 / 插入 / 克隆 / 批量插的逆操作） */
  | { op: 'delete'; ids: ID[] }
  /** 按给定顺序重排章号（重排 / 跨卷移动的逆操作；insertAfter 撤销时也要用它复原章号） */
  | { op: 'reorder'; ordered: ID[] }
  /** 把这些章的指定字段写回旧值（批量改的逆操作） */
  | {
      op: 'restore'
      rows: Array<{
        id: ID
        patch: {
          hookType: string
          pleasureType: string
          status: ChapterStatus
          wordTarget: number
        }
        /** 操作前该章的 updatedAt：执行撤销时别窗改过就跳过，不覆盖 */
        beforeUpdatedAt?: number
      }>
    }
  /** 覆盖导入的逆操作：删掉新导入的章、原样写回旧章（含 id）、清掉导入前留底 */
  | { op: 'restoreBackup'; rows: ChapterRow[]; deleteIds: ID[]; trashIds: ID[] }

export interface UndoEntry {
  /** 撤销按钮上显示的短说明，如「克隆第 5 章」 */
  label: string
  /** 逆操作命令序列，按顺序执行 */
  steps: UndoStep[]
}

/** 栈深上限：超出丢弃最早的一步，避免长会话内存/存储膨胀 */
export const UNDO_MAX = 30

const STORAGE_PREFIX = 'nf:chapter-undo:'
const STORAGE_VERSION = 2

interface Persisted {
  v: number
  stack: UndoEntry[]
}

const storageKey = (projectId: ID) => `${STORAGE_PREFIX}${projectId}`

/** 入栈并裁剪到上限；返回新栈（不可变） */
export function pushUndo(stack: UndoEntry[], entry: UndoEntry): UndoEntry[] {
  const next = [...stack, entry]
  if (next.length > UNDO_MAX) next.splice(0, next.length - UNDO_MAX)
  return next
}

/** 弹出栈顶；空栈返回 null */
export function popUndo(stack: UndoEntry[]): { entry: UndoEntry; rest: UndoEntry[] } | null {
  if (stack.length === 0) return null
  const entry = stack[stack.length - 1]
  return { entry, rest: stack.slice(0, -1) }
}

const isId = (x: unknown): x is ID => typeof x === 'number' && Number.isInteger(x) && x > 0

/** 严格校验单条命令：脏数据（旧版本 / 手改 / 截断）整条丢弃，绝不带进执行器 */
function sanitizeStep(raw: unknown): UndoStep | null {
  if (!raw || typeof raw !== 'object') return null
  const s = raw as Record<string, unknown>
  if (s.op === 'delete') {
    if (!Array.isArray(s.ids) || !s.ids.every(isId)) return null
    return { op: 'delete', ids: s.ids }
  }
  if (s.op === 'reorder') {
    if (!Array.isArray(s.ordered) || !s.ordered.every(isId)) return null
    return { op: 'reorder', ordered: s.ordered }
  }
  if (s.op === 'restore') {
    if (!Array.isArray(s.rows)) return null
    const out: Array<{
      id: ID
      patch: { hookType: string; pleasureType: string; status: ChapterStatus; wordTarget: number }
      beforeUpdatedAt?: number
    }> = []
    for (const r of s.rows) {
      if (!r || typeof r !== 'object') return null
      const row = r as Record<string, unknown>
      if (!isId(row.id) || !row.patch || typeof row.patch !== 'object') return null
      const p = row.patch as Record<string, unknown>
      if (
        typeof p.hookType !== 'string' ||
        typeof p.pleasureType !== 'string' ||
        typeof p.status !== 'string' ||
        !['planning', 'draft', 'todo', 'writing', 'done', 'published'].includes(p.status) ||
        typeof p.wordTarget !== 'number' ||
        !Number.isFinite(p.wordTarget)
      ) return null
      out.push({
        id: row.id,
        patch: {
          hookType: p.hookType,
          pleasureType: p.pleasureType,
          status: p.status as ChapterStatus,
          wordTarget: p.wordTarget,
        },
        ...(typeof row.beforeUpdatedAt === 'number' && Number.isFinite(row.beforeUpdatedAt)
          ? { beforeUpdatedAt: row.beforeUpdatedAt }
          : {}),
      })
    }
    return { op: 'restore', rows: out }
  }
  if (s.op === 'restoreBackup') {
    if (
      !Array.isArray(s.rows) ||
      !Array.isArray(s.deleteIds) || !s.deleteIds.every(isId) ||
      !Array.isArray(s.trashIds) || !s.trashIds.every(isId)
    ) return null
    const rows: ChapterRow[] = []
    for (const raw of s.rows) {
      if (!raw || typeof raw !== 'object') return null
      const r = raw as Record<string, unknown>
      if (!isId(r.id) || typeof r.index !== 'number' || !Number.isFinite(r.index)) return null
      rows.push(sanitizeChapterRow(r, 2000))
    }
    return { op: 'restoreBackup', rows, deleteIds: s.deleteIds, trashIds: s.trashIds }
  }
  return null
}

function sanitizeEntry(raw: unknown): UndoEntry | null {
  if (!raw || typeof raw !== 'object') return null
  const e = raw as Record<string, unknown>
  if (typeof e.label !== 'string' || !Array.isArray(e.steps)) return null
  const steps: UndoStep[] = []
  for (const s of e.steps) {
    const step = sanitizeStep(s)
    if (!step) return null // 一条命令坏掉，整条撤销作废，避免执行到一半
    steps.push(step)
  }
  if (steps.length === 0) return null
  return { label: e.label.slice(0, 80), steps }
}

/** 读本书撤销栈；版本不符 / 坏库 / 隐私模式一律空栈 */
export function loadUndoStack(projectId: ID): UndoEntry[] {
  try {
    const raw = localStorage.getItem(storageKey(projectId))
    if (!raw) return []
    const parsed = JSON.parse(raw) as Persisted
    if (!parsed || parsed.v !== STORAGE_VERSION || !Array.isArray(parsed.stack)) return []
    const out: UndoEntry[] = []
    for (const e of parsed.stack) {
      const entry = sanitizeEntry(e)
      if (entry) out.push(entry)
    }
    return out.slice(-UNDO_MAX)
  } catch {
    return []
  }
}

/** 写本书撤销栈；失败静默（隐私模式 / 配额满不阻断操作） */
export function saveUndoStack(projectId: ID, stack: UndoEntry[]): void {
  try {
    const body: Persisted = { v: STORAGE_VERSION, stack: stack.slice(-UNDO_MAX) }
    localStorage.setItem(storageKey(projectId), JSON.stringify(body))
  } catch {
    /* 存不住就退化成会话内可用，不影响本次操作 */
  }
}

/** 清空本书撤销栈（换项目 / 手动重置时用） */
export function clearUndoStack(projectId: ID): void {
  try {
    localStorage.removeItem(storageKey(projectId))
  } catch {
    /* 同上 */
  }
}
