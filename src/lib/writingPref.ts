import { VOLUME_WORDS } from './volumes'

/**
 * 写作数值兜底偏好（本机）：项目留空时参与估算与体检阈值的默认值。
 * 只覆盖「兜底口径」，不改动已存项目里的数值；非法 / 留空回退内置常量。
 */

export interface WritingPref {
  /** 章均字数兜底（字 / 章） */
  chapterWords: number
  /** 全书目标字数兜底（字） */
  targetWords: number
  /** 单卷体检薄底（字） */
  volMin: number
  /** 单卷体检厚顶（字） */
  volMax: number
}

const KEYS = {
  chapterWords: 'nf:pref-chapter-words',
  targetWords: 'nf:pref-target-words',
  volMin: 'nf:pref-vol-min',
  volMax: 'nf:pref-vol-max',
} as const

const DEFAULTS: WritingPref = {
  chapterWords: VOLUME_WORDS.fallbackChapterWords,
  targetWords: VOLUME_WORDS.fallbackTargetWords,
  volMin: VOLUME_WORDS.lintMin,
  volMax: VOLUME_WORDS.lintMax,
}

function readPositive(key: string, fallback: number): number {
  if (typeof localStorage === 'undefined') return fallback
  const raw = localStorage.getItem(key)
  if (raw == null || raw.trim() === '') return fallback
  const v = Number(raw)
  return Number.isFinite(v) && v > 0 ? v : fallback
}

export function readWritingPref(): WritingPref {
  let volMin = readPositive(KEYS.volMin, DEFAULTS.volMin)
  let volMax = readPositive(KEYS.volMax, DEFAULTS.volMax)
  // 薄底 ≥ 厚顶属于填反了，整体回默认，避免体检区间把所有卷都判成异常
  if (volMin >= volMax) {
    volMin = DEFAULTS.volMin
    volMax = DEFAULTS.volMax
  }
  return {
    chapterWords: readPositive(KEYS.chapterWords, DEFAULTS.chapterWords),
    targetWords: readPositive(KEYS.targetWords, DEFAULTS.targetWords),
    volMin,
    volMax,
  }
}

/** 保存偏好；传入 0 / 空 / 非法视为「恢复默认」，清掉该键。 */
export function saveWritingPref(patch: Partial<WritingPref>): void {
  const entries: Array<[keyof WritingPref, string]> = [
    ['chapterWords', KEYS.chapterWords],
    ['targetWords', KEYS.targetWords],
    ['volMin', KEYS.volMin],
    ['volMax', KEYS.volMax],
  ]
  for (const [field, key] of entries) {
    const v = patch[field]
    if (v == null) continue
    if (Number.isFinite(v) && v > 0) localStorage.setItem(key, String(Math.round(v)))
    else localStorage.removeItem(key)
  }
}

export function resetWritingPref(): void {
  Object.values(KEYS).forEach((k) => localStorage.removeItem(k))
}

export { KEYS as WRITING_PREF_KEYS }
