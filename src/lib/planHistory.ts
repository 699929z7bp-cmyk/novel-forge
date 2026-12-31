/**
 * 细纲字段历史版本（P3-1）：给反复打磨细纲的作者一剂后悔药。
 *
 * 与正文快照（snapshots.ts）共用 snapshots 表、用 kind='plan' 区分：
 *  - 正文快照存 content 文字；细纲快照存一章的规划字段（目标/冲突/钩子/爽点/人物/字数/状态/故事天…）；
 *  - 老行没有 kind 视为正文，正文页 listSnapshots 不受影响；
 *  - 删章仍走 trash.ts 的 dropSnapshots，按 chapterId 一次清空，两类快照一起清。
 *
 * 触发方式（细纲页是字段级 onBlur 保存，没有正文那种「保存前」的天然时刻）：
 *  1) 打开历史抽屉时，若当前细纲与最新一版不同，先把当前状态存一版「打开历史前」——
 *     于是任何时刻点开历史，都能至少退回点开前的那一版；
 *  2) 抽屉里「存一版」手动按钮，给「我想标记这个节点」的作者用；
 *  3) 恢复历史前，把眼前这版也存下来，点错了还回得来。
 */
import { db } from '../db/db'
import type { ChapterRow, ID, PlanSnapshotFields, SnapshotRow } from '../db/types'
import { normalizeStatus } from './chapterStatusValue'

/** 每章细纲留多少版；再多按时间淘汰最老的（与正文快照同口径） */
export const PLAN_SNAPSHOT_KEEP = 20

/** 从章行里抽出要快照的规划字段 */
export function extractPlan(chapter: Partial<PlanSnapshotFields>): PlanSnapshotFields {
  return {
    title: chapter.title ?? '',
    goal: chapter.goal ?? '',
    conflict: chapter.conflict ?? '',
    hookType: chapter.hookType ?? '',
    pleasureType: chapter.pleasureType ?? '',
    characterIds: Array.isArray(chapter.characterIds) ? [...chapter.characterIds] : [],
    wordTarget: chapter.wordTarget ?? 0,
    status: normalizeStatus(chapter.status),
    storyDay: chapter.storyDay ?? null,
    tags: Array.isArray(chapter.tags) ? [...chapter.tags] : [],
    sideLine: chapter.sideLine ?? '',
    viewpoint: chapter.viewpoint ?? '',
  }
}

/** 两版细纲是否一致（用于避免连开抽屉存出一堆相同版本） */
function samePlan(a: PlanSnapshotFields, b: PlanSnapshotFields): boolean {
  const keys: (keyof PlanSnapshotFields)[] = [
    'title', 'goal', 'conflict', 'hookType', 'pleasureType', 'wordTarget', 'status', 'storyDay', 'sideLine', 'viewpoint',
  ]
  for (const k of keys) if (a[k] !== b[k]) return false
  if (a.characterIds.length !== b.characterIds.length) return false
  if (a.characterIds.some((v, i) => v !== b.characterIds[i])) return false
  const at = a.tags ?? [], bt = b.tags ?? []
  if (at.length !== bt.length || at.some((v, i) => v !== bt[i])) return false
  return true
}

/** 列某章的细纲历史，新的在前 */
export async function listPlanHistory(chapterId: ID): Promise<SnapshotRow[]> {
  const rows = await db.snapshots.where('chapterId').equals(chapterId).toArray()
  // at 只到毫秒：同一毫秒存两版（点开历史 + 手动存一版，或全量并发时的两拍）会打平，
  // 打平后必须再按自增 id 倒序，否则「最新一版」可能停在更早那版上，去重与回滚都跟着错。
  return rows
    .filter((r) => r.kind === 'plan' && r.plan)
    .sort((a, b) => b.at - a.at || (b.id ?? 0) - (a.id ?? 0))
}

/** 存一版细纲。与最新一版相同则不存（幂等），返回是否真的存了 */
export async function snapshotPlan(
  chapter: Pick<ChapterRow, 'id' | 'projectId' | 'index'>,
  fields: PlanSnapshotFields,
  reason: string,
): Promise<boolean> {
  if (!chapter.id) return false
  const top = (await listPlanHistory(chapter.id))[0]
  if (top?.plan && samePlan(top.plan, fields)) return false
  const row: SnapshotRow = {
    projectId: chapter.projectId,
    chapterId: chapter.id,
    index: chapter.index,
    words: 0,
    // content 留一句人话摘要，历史列表里直接看得懂这版写了什么；不作为恢复数据源
    content: [fields.goal, fields.conflict].filter(Boolean).join(' / ').slice(0, 120),
    at: Date.now(),
    reason,
    kind: 'plan',
    plan: fields,
  }
  await db.snapshots.add(row)
  await prunePlanHistory(chapter.id)
  return true
}

async function prunePlanHistory(chapterId: ID): Promise<void> {
  const rows = await listPlanHistory(chapterId)
  const extra = rows.slice(PLAN_SNAPSHOT_KEEP)
  if (extra.length) await db.snapshots.bulkDelete(extra.map((r) => r.id!))
}

/**
 * 打开历史抽屉前的兜底存版：当前细纲和最新快照不同才存。
 * 这样「点开历史」这个动作本身就保证了「至少能退回点开之前」。
 */
export async function ensureBaselineSnapshot(
  chapter: Pick<ChapterRow, 'id' | 'projectId' | 'index'>,
  fields: PlanSnapshotFields,
): Promise<void> {
  await snapshotPlan(chapter, fields, '打开历史前')
}
