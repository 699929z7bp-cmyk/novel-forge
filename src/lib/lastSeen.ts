import { db } from '../db/db'
import type { ID } from '../db/types'

/**
 * 「这个人上一次出场是第几章」。
 *
 * 数据来自 settingRefs —— 设定页那张用 Aho–Corasick 扫出来的「设定 × 章」引用表，
 * 不是进正文页重新扫全书。1500 章 × 2000 字重扫一次要几百毫秒，
 * 而这只是随查栏里一行小字，不值得让打字掉帧。
 *
 * 所以：索引没建就不显示（正文页会挑空闲时建一次），绝不为了这行字卡住输入。
 */

export interface RefHitLike {
  sourceId: ID
  chapterIndex: number
}

/** 纯函数，便于单测：只保留 before 之前的章，按角色取最大章号 */
export function pickLast(hits: ReadonlyArray<RefHitLike>, before: number): Map<ID, number> {
  const out = new Map<ID, number>()
  for (const h of hits) {
    if (!(h.chapterIndex < before)) continue
    const cur = out.get(h.sourceId)
    if (cur == null || h.chapterIndex > cur) out.set(h.sourceId, h.chapterIndex)
  }
  return out
}

/** 全书角色 → 上一次出场章号（严格早于当前章） */
export async function lastSeenMap(projectId: ID, before: number): Promise<Map<ID, number>> {
  try {
    const rows = await db.settingRefs
      .where('[projectId+sourceTable]')
      .equals([projectId, 'characters'])
      .toArray()
    return pickLast(
      rows.map((r) => ({ sourceId: r.sourceId, chapterIndex: r.chapterIndex })),
      before,
    )
  } catch {
    /* 表还没建（老库迁移中）就当没有，不能让随查栏报错 */
    return new Map()
  }
}
