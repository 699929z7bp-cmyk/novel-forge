/**
 * 细纲宽表列宽（本机设备偏好，按项目隔离，不随项目同步）。
 *
 * 只调内容列宽，不改行高与数据口径；虚拟滚动占位只按行高累加，
 * 列宽变化不影响行高，占位仍然算得准。坏值、越界一律回默认，不抛错。
 */

export type ColKey =
  | 'storyDay'
  | 'goal'
  | 'conflict'
  | 'hook'
  | 'pleasure'
  | 'people'
  | 'wordTarget'
  | 'words'
  | 'status'

/** 各列默认宽（px）；标题 / 勾选 / 操作列固定，不进这套记忆 */
export const COL_DEFAULTS: Record<ColKey, number> = {
  storyDay: 64,
  goal: 180,
  conflict: 180,
  // 钩子 / 爽点 / 状态这几列里塞的是下拉框：撑够「新信息」「写作中」三个字
  hook: 92,
  pleasure: 92,
  people: 130,
  wordTarget: 84,
  words: 64,
  status: 88,
}

export const COL_MIN = 80
export const COL_MAX = 420

const key = (projectId: number) => `nf:chapter-cols:${projectId}`

/** 钳制到 [MIN, MAX]；非有限整数回默认 */
export function clampCol(col: ColKey, w: number): number {
  if (!Number.isFinite(w)) return COL_DEFAULTS[col]
  return Math.min(COL_MAX, Math.max(COL_MIN, Math.round(w)))
}

/** 清洗一份落库 / 回读的列宽：缺列回默认，越界钳制 */
export function sanitizeCols(raw: unknown): Record<ColKey, number> {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const out = { ...COL_DEFAULTS }
  for (const k of Object.keys(COL_DEFAULTS) as ColKey[]) {
    const v = Number(o[k])
    out[k] = Number.isFinite(v) ? clampCol(k, v) : COL_DEFAULTS[k]
  }
  return out
}

/** 读取本书列宽；坏库返回默认 */
export function readCols(projectId: number): Record<ColKey, number> {
  try {
    const raw = localStorage.getItem(key(projectId))
    if (!raw) return { ...COL_DEFAULTS }
    return sanitizeCols(JSON.parse(raw))
  } catch {
    return { ...COL_DEFAULTS }
  }
}

/** 保存本书列宽；同名覆盖 */
export function saveCols(projectId: number, cols: Record<ColKey, number>): void {
  try {
    localStorage.setItem(key(projectId), JSON.stringify(sanitizeCols(cols)))
  } catch {
    /* 隐私模式存不住：下次打开回默认 */
  }
}

const visKey = (projectId: number) => `nf:chapter-cols-visible:${projectId}`
/** 列显隐：只记隐藏的列；至少留一列内容，不允许全隐藏 */
export function readHiddenCols(projectId: number): ColKey[] {
  try {
    const raw = localStorage.getItem(visKey(projectId))
    if (!raw) return []
    const arr = JSON.parse(raw)
    if (!Array.isArray(arr)) return []
    const all = Object.keys(COL_DEFAULTS) as ColKey[]
    const valid = arr.filter((k): k is ColKey => all.includes(k))
    return valid.length >= all.length ? [] : valid
  } catch {
    return []
  }
}
export function saveHiddenCols(projectId: number, hidden: ColKey[]): void {
  try {
    localStorage.setItem(visKey(projectId), JSON.stringify(hidden))
  } catch {
    /* 隐私模式存不住：下次打开回默认全显 */
  }
}
