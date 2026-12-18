/**
 * 细纲常用视图：把当前筛选 / 检索组合命名保存，跟着项目行走（Project 行 planViews），
 * 随备份 / 同步跨设备带走。本文件只放纯列表函数，读写库由页面接线。
 *
 * 旧版本曾按项目隔离存本机 localStorage；这里保留一次性迁移读取，把旧键里的视图
 * 搬到项目行后清掉。坏值、缺字段一律回默认，不抛错。
 */

export type ViewStatus = 'all' | 'draft' | 'done'
export type ViewGap = 'all' | 'goal' | 'conflict' | 'hook' | 'pleasure' | 'people'
export type ViewBody = 'all' | 'has' | 'none'
export type ViewAlarm = 'all' | 'red' | 'yellow'

/** 与细纲页七组筛选 + 检索词一一对应，存进视图快照 */
export interface ChapterViewFilter {
  q: string
  fVolume: string
  fStatus: ViewStatus
  fGap: ViewGap
  fHook: string
  fPleasure: string
  fBody: ViewBody
  fAlarm: ViewAlarm
  fSideLine: string
  fViewpoint: string
}

export interface ChapterView {
  id: string
  name: string
  filter: ChapterViewFilter
  savedAt: number
}

/** 空筛选：全部「不限」 */
export const EMPTY_VIEW_FILTER: ChapterViewFilter = {
  q: '',
  fVolume: 'all',
  fStatus: 'all',
  fGap: 'all',
  fHook: 'all',
  fPleasure: 'all',
  fBody: 'all',
  fAlarm: 'all',
  fSideLine: 'all',
  fViewpoint: 'all',
}

const STATUS = new Set<ViewStatus>(['all', 'draft', 'done'])
const GAP = new Set<ViewGap>(['all', 'goal', 'conflict', 'hook', 'pleasure', 'people'])
const BODY = new Set<ViewBody>(['all', 'has', 'none'])
const ALARM = new Set<ViewAlarm>(['all', 'red', 'yellow'])

function str(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

/** 清洗落库 / 回读的筛选：枚举越界回 all，非串回默认 */
export function sanitizeFilter(raw: unknown): ChapterViewFilter {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  return {
    q: str(o.q),
    fVolume: str(o.fVolume) || 'all',
    fStatus: STATUS.has(o.fStatus as ViewStatus) ? (o.fStatus as ViewStatus) : 'all',
    fGap: GAP.has(o.fGap as ViewGap) ? (o.fGap as ViewGap) : 'all',
    fHook: str(o.fHook) || 'all',
    fPleasure: str(o.fPleasure) || 'all',
    fBody: BODY.has(o.fBody as ViewBody) ? (o.fBody as ViewBody) : 'all',
    fAlarm: ALARM.has(o.fAlarm as ViewAlarm) ? (o.fAlarm as ViewAlarm) : 'all',
    fSideLine: str(o.fSideLine) || 'all',
    fViewpoint: str(o.fViewpoint) || 'all',
  }
}

/** 两组筛选是否完全一致：用于判断「当前筛选是否还等于已存视图」 */
export function filtersEqual(a: ChapterViewFilter, b: ChapterViewFilter): boolean {
  return (
    a.q === b.q &&
    a.fVolume === b.fVolume &&
    a.fStatus === b.fStatus &&
    a.fGap === b.fGap &&
    a.fHook === b.fHook &&
    a.fPleasure === b.fPleasure &&
    a.fBody === b.fBody &&
    a.fAlarm === b.fAlarm &&
    a.fSideLine === b.fSideLine &&
    a.fViewpoint === b.fViewpoint
  )
}

/** 清洗项目行里存的视图数组；坏库返回空数组 */
export function sanitizeViews(raw: unknown): ChapterView[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
    .map((x, i) => ({
      id: typeof x.id === 'string' && x.id ? x.id : `v${i}`,
      name: str(x.name).trim().slice(0, 24) || `视图 ${i + 1}`,
      filter: sanitizeFilter(x.filter),
      savedAt: typeof x.savedAt === 'number' && Number.isFinite(x.savedAt) ? x.savedAt : Date.now(),
    }))
}

/**
 * 保存 / 更新视图（纯函数）：同名覆盖（按名称命中），否则新增。
 * 返回保存后的完整列表，供页面刷新 state 并写回项目行。
 */
export function saveViewInto(
  views: ChapterView[],
  name: string,
  filter: ChapterViewFilter,
): ChapterView[] {
  const trimmed = name.trim().slice(0, 24) || '未命名视图'
  const existing = views.find((v) => v.name === trimmed)
  if (existing) {
    return views.map((v) =>
      v === existing ? { ...v, filter: sanitizeFilter(filter), savedAt: Date.now() } : v,
    )
  }
  return [
    ...views,
    {
      id: `v${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      name: trimmed,
      filter: sanitizeFilter(filter),
      savedAt: Date.now(),
    },
  ]
}

/** 删除指定视图（纯函数）；返回删除后的完整列表 */
export function deleteViewFrom(views: ChapterView[], id: string): ChapterView[] {
  return views.filter((v) => v.id !== id)
}

/** 旧版本机键前缀：仅用于一次性把老视图迁到项目行 */
const LEGACY_PREFIX = 'nf:chapter-views:'
const legacyKey = (projectId: number) => `${LEGACY_PREFIX}${projectId}`

/** 读取旧本机键里的视图（迁移用）；坏库返回空 */
export function readLegacyViews(projectId: number): ChapterView[] {
  try {
    const raw = localStorage.getItem(legacyKey(projectId))
    if (!raw) return []
    return sanitizeViews(JSON.parse(raw))
  } catch {
    return []
  }
}

/** 清掉旧本机键（迁移完成后调用） */
export function clearLegacyViews(projectId: number): void {
  try {
    localStorage.removeItem(legacyKey(projectId))
  } catch {
    /* 隐私模式清不掉就算了 */
  }
}
