/**
 * 数值表「有没有值」的唯一口径。
 *
 * 新建一条数值时 value 是 null（不是 0）：把「没填」当成 0，
 * 正文校验会拿 0 去比全书（作者写「楼里住着三百人」直接被报错），
 * 体检和「有名无值」快筛也会跟着说谎。
 */
export const hasNumericValue = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** 列表徽标 / 详情里显示用：没填就说没填，别显示 0 */
export const numericLabel = (v: unknown, unit?: string | null): string =>
  hasNumericValue(v) ? `${v}${(unit ?? '').trim()}` : '未填'
