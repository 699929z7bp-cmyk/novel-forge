/**
 * 「这一章被别人改过」的唯一判定口径。
 *
 * 正文页有三处写库前要问这句话：自动落盘 flush、AI 改写替换、历史恢复。
 * 原来三处各写一遍 `row.updatedAt !== baseStamp && row.content !== latest`，
 * 条件略有出入就是维护陷阱——改漏一处，那个入口就会拿旧文本静默盖掉别人刚写的字。
 *
 * 规则（三条缺一不可，理由见 tests/writeGuard.test.ts）：
 *   1. 库里没有这一行 → 不是冲突（章被删了，调用方另有处理）。
 *   2. updatedAt 没变 → 是自己的回声，不算冲突。
 *   3. 内容和我的一样 → 没有信息会被覆盖，也不算冲突。
 *
 * 注意：判断「别人写过」必须比时间戳，不能只比内容；反过来，判断「会不会盖掉东西」
 * 又必须比内容。两个条件合起来才是「别人改过、且我这一版和他不一样」。
 */
import type { ChapterRow } from '../db/types'

/** 判定所需的最小行结构，方便单测构造、也避免把整章读进判定函数 */
export type ChapterStamp = Pick<ChapterRow, 'updatedAt' | 'content'>

export interface ChangedElsewhere {
  /** 库里那一版的内容，冲突条据此显示「对方 N 字」并提供二选一 */
  theirs: string
  /** 对方那一版的时间戳，冲突条显示成具体时刻 */
  at: number
}

export function changedByOther(
  row: ChapterStamp | null | undefined,
  baseStamp: number,
  myLatest: string,
): ChangedElsewhere | null {
  if (!row) return null
  if (row.updatedAt === baseStamp) return null
  if (row.content === myLatest) return null
  return { theirs: row.content, at: row.updatedAt }
}
