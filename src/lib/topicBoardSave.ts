import { db, now } from '../db/db'
import type { TopicBoard } from './topicBoard'

/**
 * 市场证据的唯一写入口：只写会变的三样（scans / risks / updatedAt）。
 *
 * `rings` 是旧四环（各 25 分、总分 80 准入）留下的死字段，2026-12 起既不判定也不展示。
 * 早先的写法是 `put({ ...next })`——等于每次存一条避雷，都把那份旧分数原样覆盖一遍。
 * 改成 patch 式写入后：
 * - 老项目里那四个数保持原样，不再被新代码碰（真清掉要等确认没有旧库要兼容，见清单 P3-2）；
 * - 行还不存在（新项目第一次记）时，才 put 一整行，此时 rings 本就是空值。
 */
export async function saveTopicBoard(projectId: number, next: TopicBoard): Promise<void> {
  const patch = { scans: next.scans, risks: next.risks, updatedAt: now() }
  const updated = await db.topicBoards.update(projectId, patch)
  if (!updated) await db.topicBoards.put({ ...next, projectId, ...patch })
}
