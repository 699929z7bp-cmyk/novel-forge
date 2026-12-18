/**
 * localStorage 安全封装。
 *
 * 正文页是整本书里最依赖 localStorage 的一页：排版偏好、光标位置、未落盘救生圈、
 * 上次读到第几章全在这里。裸 getItem/setItem 在隐私模式、配额满、企业策略禁用
 * 存储的环境里会直接抛异常——写不进偏好是小事，异常冒泡到渲染里让编辑器白屏是大事。
 *
 * 约定：读失败一律回退（null / 传入的默认值），写失败静默丢弃。
 * 这些键都是「本机便利」，丢掉不影响正文数据本身（正文在 IndexedDB / 云端）。
 */

export function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function safeSet(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value)
    return true
  } catch {
    return false
  }
}

export function safeRemove(key: string): void {
  try {
    localStorage.removeItem(key)
  } catch {
    /* 存储不可用时本就没有可删的东西 */
  }
}

/** 数字偏好读取：脏值/非正数一律回退，不让坏值把 style 变成 NaN */
export function safeNum(key: string, fallback: number): number {
  const raw = safeGet(key)
  if (raw == null) return fallback
  const v = Number(raw)
  return Number.isFinite(v) && v > 0 ? v : fallback
}
