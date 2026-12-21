/**
 * 大批量替换的第二道门。
 *
 * 为什么按「涉及章数」而不是按角色：能改正文的只有作者（见 lib/permission.ts 的角色矩阵，
 * 编辑 / 运营 / 只读都没有 edit）。把全书替换按身份藏起来，等于把作者自己的工具藏了。
 * 真正的风险不是「谁点的」，是「一次动多少」——1500 章的书点错一下，代价是半本书。
 * 所以门槛放在范围上：≥50 章要再点一次，且按钮自己改成「确认改 N 章 M 处」。
 */
export const BIG_BATCH = 50

/** 这一次点「开始替换」是不是只该 arm（不真动手） */
export function needsArm(chapters: number, armed: boolean): boolean {
  if (armed) return false
  return chapters >= BIG_BATCH
}

/** arm 之后按钮上写什么，把代价摆在眼前 */
export function armLabel(chapters: number, hits: number): string {
  return '确认改 ' + chapters + ' 章 ' + hits + ' 处'
}
