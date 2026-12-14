/**
 * 外部榜单数据源：DaoSearch（https://daosearch.io）
 *
 * 边界写死在这里：
 * 1. 只取公开热度榜（月票、读者数、收藏、推荐票等）。首订 / 均订任何平台都不公开展示，
 *    本层拿不到，也不假装能拿到——拉进来的书首订列留空，全职判断仍需自查。
 * 2. 无后端：桌面版经 Rust 的 cloud_get 转发（请求不带 Origin，绕开 CORS）；
 *    网页版直连会被对方 cors_not_allowed 拒绝，统一回退「批量粘贴」。
 * 3. Key 只存本次会话（sessionStorage），不进 localStorage、不进备份、不随书同步。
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

/* ---------------- Key 存储：只在本次会话 ---------------- */

const KEY = 'nf:ds-key'

export function readDsKey(): string {
  try {
    return sessionStorage.getItem(KEY) ?? ''
  } catch {
    return ''
  }
}

export function writeDsKey(v: string): void {
  try {
    if (v) sessionStorage.setItem(KEY, v)
    else sessionStorage.removeItem(KEY)
  } catch {
    /* 隐私模式：只留内存由调用方持有 */
  }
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
      throw new DsError('网页版无法直连 DaoSearch（对方禁止跨域），请用桌面版，或改用批量粘贴')
    }
    const msg = e instanceof Error ? e.message : ''
    // 旧桌面版还没有 cloud_get 命令（尚未随本次更新重新编译）
    if (/cloud_get|unknown command|command.*not (found|registered)/i.test(msg)) {
      throw new DsError('当前桌面版还没有联网榜单能力，请更新到最新版桌面应用，或改用批量粘贴')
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
  if (status === 429) throw new DsError('当日额度用尽（429），明天再来，或改用批量粘贴')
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
    ? b.metrics
        .slice(0, 1)
        .map((m: any) => `${m.label || m.key} ${fmtNum(m.value)}`)
        .filter(Boolean)
        .join(' · ')
    : ''
  return {
    source: b.source ?? '',
    sourceBookId: b.source_book_id ? String(b.source_book_id) : '',
    title,
    author,
    genre,
    status: b.status || '',
    words,
    synopsis: b.synopsis_excerpt || '',
    tags,
    hot,
    position,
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
  const params: Record<string, string> = { view: 'compact' }
  if (channel) params.channel = channel
  const data = await dsGet<{ entries?: RawEntry[] }>(`/${source}/rankings/${board}`, params, key)
  return (data.entries ?? []).map((e) => dsMapBook(e.book, e.position)).filter((b) => b.title)
}
