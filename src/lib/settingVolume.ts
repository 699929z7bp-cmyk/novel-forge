/**
 * 卷次视图与按序分卷（第 7 批 #4 / #6）。
 *
 * 设定页已经有「未标卷」快筛与「批量标卷」，缺的是两件事：
 *  1. 看「第 3 卷要释放哪些设定、够不够」—— 一栏里 60 条混着排，看不见卷；
 *  2. 一次把 20 条按顺序摊到 1/2/3 卷，而不是分三次手工标。
 *
 * 都做成纯函数：卷号规则能单测，UI 只负责选与点。
 */

/** 卷次上限：与批量标卷下拉保持一致（12 卷；超出走「卷次」字段手填） */
export const VOLUME_MAX = 12

export function volumeLabel(v: number | null | undefined): string {
  return v == null ? '未标卷' : `第 ${v} 卷`
}

/** 一栏里各卷各有多少条：列表头的「全部卷」下拉与卷次条都用它 */
export function countByVolume<T>(rows: readonly T[], key = 'revealVolume'): {
  total: number
  unmarked: number
  byVolume: Map<number, number>
} {
  const byVolume = new Map<number, number>()
  let unmarked = 0
  for (const r of rows) {
    const v = (r as unknown as Record<string, unknown>)[key]
    if (v == null || v === '') {
      unmarked++
      continue
    }
    const n = Number(v)
    if (!Number.isFinite(n)) {
      unmarked++
      continue
    }
    byVolume.set(n, (byVolume.get(n) ?? 0) + 1)
  }
  return { total: rows.length, unmarked, byVolume }
}

/**
 * 按序分卷：`count` 条、每卷 `per` 条、从第 `start` 卷开始，返回每条的卷号。
 *
 * 例：splitVolumes(5, 2) → [1,1,2,2,3]
 * `per` 不是正整数 / count 为 0 → 空数组（调用方据此拒绝执行，不要静默改成 1）
 */
export function splitVolumes(count: number, per: number, start = 1): number[] {
  if (!Number.isFinite(count) || count < 1) return []
  if (!Number.isFinite(per) || per < 1) return []
  const base = Number.isFinite(start) && start >= 1 ? Math.floor(start) : 1
  const step = Math.floor(per)
  return Array.from({ length: Math.floor(count) }, (_, i) => base + Math.floor(i / step))
}
