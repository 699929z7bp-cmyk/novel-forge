/**
 * 卷次的唯一清洗口径。
 *
 * 以前「释放卷次」是一个裸 number 输入：-1、1.5、0 都能打进去，保存修好之后
 * 会原样落库，然后「第 -1 卷释放」出现在体检清单里。卷次是整数、从 1 起，
 * 这一条不需要在五个字段定义里各写一遍。
 */

/** 任何来源的卷次 → 合法的正整数，或 null（表示未释放） */
export function clampVolume(v: unknown): number | null {
  if (v == null || v === '') return null
  const n = typeof v === 'number' ? v : Number(v)
  if (!Number.isFinite(n)) return null
  const i = Math.floor(n)
  // 0 / 负数不是「第 0 卷」，是没填
  return i >= 1 ? i : null
}

/** 卷次字段的 key 统一以 Volume 结尾：改字段时按这个约定自动清洗 */
export const isVolumeKey = (key: string): boolean => /volume$/i.test(key)

/** 保存前把一行里所有卷次字段过一遍，避免旧草稿绕过输入框 */
export function clampVolumes<T extends Record<string, unknown>>(row: T): T {
  let out: T | null = null
  for (const k of Object.keys(row)) {
    if (!isVolumeKey(k)) continue
    const next = clampVolume(row[k])
    if (next !== row[k]) {
      out = out ?? { ...row }
      ;(out as Record<string, unknown>)[k] = next
    }
  }
  return out ?? row
}
