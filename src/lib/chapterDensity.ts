/**
 * 细纲列表密度档位（本机设备偏好，不随项目同步）。
 *
 * 三档：comfortable 宽松 / compact 紧凑 / tight 密集。
 * 只影响行距、行高、字号与间距，不改任何数据口径。
 */

export type ChapterDensity = 'comfortable' | 'compact' | 'tight'

const DENSITY_KEY = 'nf:chapter-density'

export const DENSITY_ORDER: ChapterDensity[] = ['comfortable', 'compact', 'tight']

export const DENSITY_LABEL: Record<ChapterDensity, string> = {
  comfortable: '宽松',
  compact: '紧凑',
  tight: '密集',
}

/** 宽表窗口化虚拟滚动的行高：必须和真实渲染高度一致，占位才算得准 */
const ROW_HEIGHT: Record<ChapterDensity, number> = {
  comfortable: 48,
  compact: 40,
  tight: 34,
}

export function rowHeight(d: ChapterDensity): number {
  return ROW_HEIGHT[d] ?? ROW_HEIGHT.comfortable
}

export function readDensity(): ChapterDensity {
  try {
    const v = localStorage.getItem(DENSITY_KEY)
    // 默认紧凑（40px）：一章一行的细纲，宽松档 48px 一屏只看得到十几章，
    // 老用户存过档就按存的来，只有没存过的人拿到新默认。
    return v === 'comfortable' || v === 'tight' ? v : 'compact'
  } catch {
    return 'compact'
  }
}

export function saveDensity(d: ChapterDensity): void {
  try {
    localStorage.setItem(DENSITY_KEY, d)
  } catch {
    /* 隐私模式存不住就算了：下次打开回到默认的紧凑 */
  }
}

/** 循环到下一档：宽松 → 紧凑 → 密集 → 宽松 */
export function nextDensity(d: ChapterDensity): ChapterDensity {
  const i = DENSITY_ORDER.indexOf(d)
  return DENSITY_ORDER[(i + 1) % DENSITY_ORDER.length]
}
