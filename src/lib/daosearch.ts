/**
 * 外部榜单数据源：DaoSearch（https://daosearch.io）
 *
 * 边界写死在这里：
 * 1. 只取公开热度榜（月票、读者数、收藏、推荐票等）。首订 / 均订任何平台都不公开展示，
 *    本层拿不到，也不假装能拿到——拉进来的书首订列留空，全职判断仍需自查。
 * 2. 无后端：桌面版经 Rust 的 cloud_get 转发（请求不带 Origin，绕开 CORS）；
 *    网页版直连会被对方 cors_not_allowed 拒绝，回退到页面的「手动录入」粘贴书单。
 * 3. Key 存在本机 localStorage（nf:ds-key，本机记住、重开不用重输），
 *    不进备份、不随书同步、不进云端；设置页可一键清除。
 *
 * 商用须知：DaoSearch 个人 / 研究 / 社区免费，商用需先取得对方书面许可；
 * 不得转卖数据、不得把数据放进付费墙。
 */

export class DsError extends Error {}

const BASE = 'https://daosearch.io/api/v1'

/** 覆盖的源。board / 指标口径以运行时 GET /sources 为准，这里只列入口。 */
export const DS_SOURCES = [
  { key: 'qidian', zh: '起点中文网' },
  { key: 'fanqie', zh: '番茄小说' },
  { key: 'jjwxc', zh: '晋江文学城' },
  { key: 'faloo', zh: '飞卢小说网' },
  { key: 'qimao', zh: '七猫免费小说' },
  { key: 'zongheng', zh: '纵横中文网' },
  { key: 'seventeenk', zh: '17K小说网' },
  { key: 'sfacg', zh: 'SF轻小说' },
  { key: 'ciweimao', zh: '刺猬猫' },
  { key: 'changpei', zh: '长佩文学' },
  { key: 'shuqi', zh: '书旗小说' },
] as const

/** 平台 key → 中文名（只给展示用）。认不出的 key 原样返回，不假装认识。 */
const SOURCE_ZH = new Map<string, string>(DS_SOURCES.map((s) => [s.key, s.zh]))

export function dsSourceZh(key: string): string {
  if (!key) return ''
  return SOURCE_ZH.get(key) ?? key
}

/** 源口径的连载状态 → 中文。认不出的原样返回，别一律说成「连载」。 */
export function dsStatusZh(status: string): { zh: string; done: boolean; paused: boolean } {
  // 老数据 / 手录行可能没有 status：兜成空串，别让整页白屏
  const s = String(status ?? '').trim().toLowerCase()
  if (!s) return { zh: '', done: false, paused: false }
  if (s === 'completed' || s === '完结' || s === 'finished' || s === 'done' || s === 'full') {
    return { zh: '完结', done: true, paused: false }
  }
  if (s === 'paused' || s === '断更' || s === 'stalled' || s === 'hiatus' || s === 'frozen') {
    return { zh: '断更', done: false, paused: true }
  }
  if (s === 'ongoing' || s === 'serializing' || s === '连载' || s === 'active' || s === 'updating') {
    return { zh: '连载', done: false, paused: false }
  }
  return { zh: status, done: false, paused: false }
}

/* ---------------- Key 存储：落本地记住，更新/重开不用重输（不进备份、不随书同步） ---------------- */

const KEY = 'nf:ds-key'

export function readDsKey(): string {
  try {
    return localStorage.getItem(KEY) ?? sessionStorage.getItem(KEY) ?? ''
  } catch {
    return ''
  }
}

export function writeDsKey(v: string): void {
  try {
    if (v) {
      localStorage.setItem(KEY, v)
      sessionStorage.removeItem(KEY)
    } else {
      localStorage.removeItem(KEY)
      sessionStorage.removeItem(KEY)
    }
  } catch {
    /* 隐私模式：只留内存由调用方持有 */
  }
}

/** 清除本机保存的 Key（设置 → 数据与备份里的「清除 Key」走这里）：两处都清，不留下半份 */
export function clearDsKey(): void {
  writeDsKey('')
}

/* ---------------- 通道：桌面走 Rust，网页直连（会被 CORS 拒） ---------------- */

function inDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

interface RawBoard {
  board: string
  label: string
  zh?: string
  ranked_by?: string
  default_channel?: string
  channels?: { channel: string; label: string; zh?: string }[]
}

interface RawEntry {
  position?: number
  book?: unknown
}

export interface DsChannel {
  channel: string
  zh: string
}

export interface DsBoard {
  board: string
  zh: string
  label: string
  rankedBy: string
  defaultChannel: string
  channels: DsChannel[]
}

export interface DsBook {
  source: string
  sourceBookId: string
  title: string
  author: string
  genre: string
  /** completed / 其他（源口径，不映射成中文，由展示层判断） */
  status: string
  /** 万字 */
  words: number
  synopsis: string
  tags: string[]
  /** 代表热度文案，只在预览里看，不落库 */
  hot: string
  position?: number
  /** 封面图 URL（view=full 的 cover_url），缺失为空串，不报错 */
  cover?: string
}

async function dsGet<T>(path: string, params: Record<string, string>, key: string): Promise<T> {
  const qs = new URLSearchParams(params).toString()
  const url = BASE + path + (qs ? `?${qs}` : '')
  const headers: Record<string, string> = {
    Authorization: `Bearer ${key.trim()}`,
    'User-Agent': 'novel-forge/1.0',
    Accept: 'application/json',
  }

  let status = 0
  let text = ''
  try {
    if (inDesktop()) {
      const { invoke } = await import('@tauri-apps/api/core')
      const [s, t] = await invoke<[number, string]>('cloud_get', { url, headers })
      status = s
      text = t
    } else {
      const resp = await fetch(url, { headers })
      status = resp.status
      text = await resp.text()
    }
  } catch (e) {
    // 网页版：CORS 预检被拒 / 断网，fetch 直接 reject；桌面版：Rust 命令异常
    if (!inDesktop()) {
      throw new DsError('网页版无法直连 DaoSearch（对方禁止跨域），请用桌面版，或在下方「手动录入」粘贴书单')
    }
    const msg = e instanceof Error ? e.message : ''
    // 旧桌面版还没有 cloud_get 命令（尚未随本次更新重新编译）
    if (/cloud_get|unknown command|command.*not (found|registered)/i.test(msg)) {
      throw new DsError('当前桌面版还没有联网榜单能力，请更新到最新版桌面应用，或在下方「手动录入」粘贴书单')
    }
    throw new DsError(`请求失败：${msg}`)
  }

  let body: any = {}
  try {
    body = JSON.parse(text)
  } catch {
    /* 非 JSON 走状态码判断 */
  }
  if (status === 401) throw new DsError('Key 无效或未填（401），去 daosearch.io 账户页重取')
  if (status === 403) throw new DsError('对方拒绝了请求（403）：网页版无法直连，请用桌面版，或检查 Key 是否被停')
  if (status === 404) throw new DsError('没找到这个榜单（404），换个源或榜单试试')
  if (status === 429) throw new DsError('当日额度用尽（429），明天再来，或在下方「手动录入」粘贴书单')
  if (status < 200 || status >= 300) {
    throw new DsError(`接口返回 ${status}：${(body.error?.message ?? text).slice(0, 160)}`)
  }
  return body.data as T
}

/* ---------------- 榜单拉取 ---------------- */

function fmtNum(n: unknown): string {
  const v = Number(n)
  if (!Number.isFinite(v)) return ''
  if (v >= 1e8) return `${(v / 1e8).toFixed(1)}亿`
  if (v >= 1e4) return `${(v / 1e4).toFixed(1)}万`
  return String(v)
}

/** 指标 key → 中文名；API 只给英文 label，这里按 key 译，未收录不显示，避免英文 */
const METRIC_CN: Record<string, string> = {
  monthly_votes: '月票',
  recommendation_votes: '推荐票',
  votes: '票数',
  recs: '推荐票',
  fans: '粉丝',
  reads: '读者',
  score: '评分',
  shelves: '加书架',
  clicks: '点击',
  collect: '收藏',
  collections: '收藏',
  gifts: '礼物',
  reward: '打赏',
  followers: '关注',
}

/** 指标周期 → 中文 */
const PERIOD_CN: Record<string, string> = {
  month: '本月',
  all_time: '累计',
  current: '近14天',
  week: '本周',
  day: '今日',
}

function metricText(m: any): string {
  const label = METRIC_CN[m.key]
  if (!label) return ''
  if (m.key === 'score') return `${m.value}分`
  const period = PERIOD_CN[m.period] ? PERIOD_CN[m.period] : ''
  return `${period}${label} ${fmtNum(m.value)}`.trim()
}

/** 把 DaoSearch 原始书目行归一化成 DsBook（纯函数，可测）。 */
export function dsMapBook(raw: unknown, position?: number): DsBook {
  const b = (raw ?? {}) as Record<string, any>
  const title: string = b.title?.zh || b.title?.en || ''
  const author: string = b.author?.zh || b.author?.en || ''
  const words = b.word_count ? Math.round(Number(b.word_count) / 10000) : 0
  const genre: string = b.genre?.zh || b.genre?.en || ''
  const tags: string[] = Array.isArray(b.tags)
    ? b.tags.map((t: any) => t?.zh || t?.en).filter(Boolean)
    : []
  if (genre && !tags.includes(genre)) tags.unshift(genre)
  const hot = Array.isArray(b.metrics)
    ? b.metrics.map(metricText).filter(Boolean).join(' · ')
    : ''
  return {
    source: b.source ?? '',
    sourceBookId: b.source_book_id ? String(b.source_book_id) : '',
    title,
    author,
    genre,
    status: b.status || '',
    words,
    synopsis: '', // API 仅提供英文简介，不展示，避免满屏英文
    tags,
    hot,
    position,
    cover:
      b.cover_url || b.cover?.url || (typeof b.cover === 'string' ? b.cover : '') || '',
  }
}

/** 列一个源的榜单板。板会增减，不硬编码。 */
export async function dsBoards(source: string, key: string): Promise<DsBoard[]> {
  const data = await dsGet<RawBoard[]>(`/${source}/rankings`, {}, key)
  return (data ?? []).map((b) => ({
    board: b.board,
    zh: b.zh || b.label,
    label: b.label,
    rankedBy: b.ranked_by || '',
    defaultChannel: b.default_channel || 'overall',
    channels: (b.channels ?? []).map((c) => ({ channel: c.channel, zh: c.zh || c.label })),
  }))
}

/** 拉一个榜单当前页的条目，返回去空后的书。 */
export async function dsBoardEntries(
  source: string,
  board: string,
  key: string,
  channel?: string,
): Promise<DsBook[]> {
  const params: Record<string, string> = { view: 'full' }
  if (channel) params.channel = channel
  const data = await dsGet<{ entries?: RawEntry[] }>(`/${source}/rankings/${board}`, params, key)
  return (data.entries ?? []).map((e) => dsMapBook(e.book, e.position)).filter((b) => b.title)
}
