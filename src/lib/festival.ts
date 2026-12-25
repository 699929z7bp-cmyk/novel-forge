/**
 * 节日氛围识别：按真实日期命中公历 / 农历节日，返回氛围元数据。
 * 纯函数，不碰 DOM；开关与「试看」的持久化在文件末尾单独提供。
 *
 * 农历节日不跑日期换算，直接挂「公历日期对照表」：每一年的春节、端午、七夕、中秋
 * 公历日期是确定值，对照锚点可核对；表外年份未命中就回落到默认，绝不错显示。
 * 新增年份时按同一结构往下补即可。
 */

export type FestivalId =
  | 'newyear'
  | 'spring'
  | 'lantern'
  | 'dragon'
  | 'qixi'
  | 'midautumn'
  | 'national'
  | 'christmas'
  | 'valentine'

export type DecorKind =
  | 'confetti'
  | 'lantern'
  | 'moon'
  | 'stars'
  | 'petals'
  | 'snow'
  | 'flags'
  | 'leaves'

export interface FestivalMeta {
  id: FestivalId
  name: string
  tagline: string
  decor: DecorKind
  /** 同一天撞多个节时的优先级，高者优先 */
  rank: number
  /**
   * 装饰用的两个色：主色 / 副色。只给设置页的试看色点用，
   * 与 index.css 里各节日的 --fest-a / --fest-b 是同两个值，改色时两处一起改。
   */
  tone: [string, string]
}

export const FESTIVALS: FestivalMeta[] = [
  { id: 'spring', name: '春节', tagline: '爆竹声中一岁除，春风送暖入屠苏', decor: 'lantern', rank: 100, tone: ['#c0392b', '#e8b84b'] },
  { id: 'midautumn', name: '中秋', tagline: '但愿人长久，千里共婵娟', decor: 'moon', rank: 90, tone: ['#a8791f', '#e0b34e'] },
  { id: 'lantern', name: '元宵', tagline: '东风夜放花千树，一夜鱼龙舞', decor: 'lantern', rank: 80, tone: ['#d2691e', '#f0c06a'] },
  { id: 'dragon', name: '端午', tagline: '彩线轻缠红玉臂，小符斜挂绿云鬟', decor: 'leaves', rank: 70, tone: ['#2f7d5b', '#6b9e3f'] },
  { id: 'qixi', name: '七夕', tagline: '迢迢牵牛星，皎皎河汉女', decor: 'stars', rank: 60, tone: ['#6a5acd', '#e8c46a'] },
  { id: 'national', name: '国庆', tagline: '山河锦绣，国泰民安', decor: 'flags', rank: 50, tone: ['#c8161d', '#e8b84b'] },
  { id: 'newyear', name: '跨年 · 元旦', tagline: '新岁将启，万象更新', decor: 'confetti', rank: 40, tone: ['#3b5bdb', '#e8b84b'] },
  { id: 'christmas', name: '圣诞', tagline: '岁末寒天，灯火可亲', decor: 'snow', rank: 30, tone: ['#17694a', '#c31f2b'] },
  { id: 'valentine', name: '情人节', tagline: '愿有岁月可回首', decor: 'petals', rank: 20, tone: ['#d65a7a', '#e8a7b8'] },
]

/** 农历节日的公历日期对照：key 为本地日期 YYYY-MM-DD，value 为节日标识 */
const LUNAR_FESTIVAL: Record<string, FestivalId> = {
  // 2024（甲辰）
  '2024-02-10': 'spring',
  '2024-06-10': 'dragon',
  '2024-08-10': 'qixi',
  '2024-09-17': 'midautumn',
  // 2025（乙巳）
  '2025-01-29': 'spring',
  '2025-05-31': 'dragon',
  '2025-08-29': 'qixi',
  '2025-10-06': 'midautumn',
  // 2026（丙午）
  '2026-02-17': 'spring',
  '2026-06-19': 'dragon',
  '2026-08-19': 'qixi',
  '2026-09-25': 'midautumn',
}

function dateKey(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

function matchSolar(d: Date): FestivalId | null {
  const m = d.getMonth() + 1
  const day = d.getDate()
  if (m === 12 && day === 31) return 'newyear'
  if (m === 1 && day === 1) return 'newyear'
  if (m === 10 && day >= 1 && day <= 7) return 'national'
  if (m === 12 && (day === 24 || day === 25)) return 'christmas'
  if (m === 2 && day === 14) return 'valentine'
  return null
}

/** 识别当天命中的节日；农历对照表优先于公历。无命中返回 null。 */
export function detectFestival(date: Date = new Date()): FestivalId | null {
  const lunarHit = LUNAR_FESTIVAL[dateKey(date)]
  if (lunarHit) return lunarHit
  return matchSolar(date)
}

export function getFestivalMeta(id: FestivalId): FestivalMeta {
  return FESTIVALS.find((f) => f.id === id) ?? FESTIVALS[0]
}

export function isFestivalId(v: string | null): v is FestivalId {
  return !!v && FESTIVALS.some((f) => f.id === v)
}

/* ---------------- 开关持久化 ---------------- */

const FESTIVAL_KEY = 'nf:festival'

/** 节日氛围总开关，默认开启；读不到也按开处理。 */
export function readFestivalEnabled(): boolean {
  try {
    return localStorage.getItem(FESTIVAL_KEY) !== 'off'
  } catch {
    return true
  }
}

export function saveFestivalEnabled(v: boolean): void {
  try {
    localStorage.setItem(FESTIVAL_KEY, v ? 'on' : 'off')
  } catch {
    /* 存不下不影响当前这屏 */
  }
}

/* ---------------- 试看（不等节日也能看每一套） ---------------- */

const PREVIEW_KEY = 'nf:festival-preview'

/** 试看某一天的节日：存的节日 id；空 = 按真实日期。 */
export function readFestivalPreview(): FestivalId | null {
  try {
    const v = localStorage.getItem(PREVIEW_KEY)
    return isFestivalId(v) ? v : null
  } catch {
    return null
  }
}

export function saveFestivalPreview(id: FestivalId | null): void {
  try {
    if (id) localStorage.setItem(PREVIEW_KEY, id)
    else localStorage.removeItem(PREVIEW_KEY)
  } catch {
    /* 同上 */
  }
}

/**
 * 综合开关、试看与日期：开关关闭 → null；试看优先于日期；
 * 都没有则按今天命中；非节日返回 null。
 */
export function activeFestival(date: Date = new Date()): FestivalMeta | null {
  if (!readFestivalEnabled()) return null
  const preview = readFestivalPreview()
  if (preview) return getFestivalMeta(preview)
  const id = detectFestival(date)
  return id ? getFestivalMeta(id) : null
}
