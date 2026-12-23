/**
 * 内置素材库（来自「墨稿桌面版」6,133 条内置模板，去重后 6,083 条 / 104 万字）。
 *
 * 数据不在 bundle 里：`public/library/index.json`（索引）+ `public/library/shard/cat-XX.json`（按分类的全文）。
 * 打开「内置库」时才取索引，点开某条才取分片——正文页首屏一行代码都不多加载。
 *
 * 这个文件只放纯函数 + 两个取数函数，方便单测直接喂内存对象。
 */
import type { ID, MaterialRow } from '../db/types'

/** 索引里的一条：只有搜索结果要用的字段，正文要另取分片 */
export interface LibIndexItem {
  id: string
  /** 分类 key，对应 shard/cat-XX.json */
  key: string
  framework: string
  title: string
  desc: string
  tags: string[]
  /** 正文字数，用来在列表里给「这条够不够用」一个直观量 */
  len: number
}

export interface LibCat {
  key: string
  name: string
  n: number
}

export interface LibIndex {
  v: number
  built: string
  source: string
  cats: LibCat[]
  items: LibIndexItem[]
}

/** 分片里的一条：带正文 */
export interface LibShardItem {
  id: string
  title: string
  framework: string
  tags: string[]
  content: string
}

const BASE = (() => {
  const env = (import.meta as { env?: { BASE_URL?: string } }).env
  const b = env?.BASE_URL ?? '/'
  return b.endsWith('/') ? b : b + '/'
})()

export const LIB_INDEX_URL = `${BASE}library/index.json`
export function libShardUrl(key: string) {
  return `${BASE}library/shard/${key}.json`
}

/**
 * 索引是紧凑数组（`[id, key, framework, title, desc, tags[], len]`），比对象字面量小约 40%。
 * 字段顺序必须和 scripts/build-library.mjs 里一致；这里对缺字段做了兜底，不让坏数据把页面搞崩。
 */
export function parseLibIndex(raw: unknown): LibIndex {
  const o = (raw ?? {}) as Record<string, unknown>
  const items: LibIndexItem[] = []
  for (const row of Array.isArray(o.items) ? o.items : []) {
    if (!Array.isArray(row)) continue
    const [id, key, framework, title, desc, tags, len] = row as unknown[]
    if (!id || !title) continue
    items.push({
      id: String(id),
      key: String(key ?? ''),
      framework: String(framework ?? ''),
      title: String(title),
      desc: String(desc ?? ''),
      tags: Array.isArray(tags) ? tags.map(String) : [],
      len: Number(len) || 0,
    })
  }
  const cats: LibCat[] = (Array.isArray(o.cats) ? o.cats : []).map((c) => {
    const x = (c ?? {}) as Record<string, unknown>
    return { key: String(x.key ?? ''), name: String(x.name ?? '未分类'), n: Number(x.n) || 0 }
  })
  return {
    v: Number(o.v) || 1,
    built: String(o.built ?? ''),
    source: String(o.source ?? ''),
    cats: cats.filter((c) => c.key),
    items,
  }
}

export async function loadLibIndex(fetchImpl: typeof fetch = fetch): Promise<LibIndex> {
  const res = await fetchImpl(LIB_INDEX_URL)
  if (!res.ok) throw new Error(`内置库索引没取到（HTTP ${res.status}）`)
  return parseLibIndex(await res.json())
}

export async function loadLibShard(key: string, fetchImpl: typeof fetch = fetch): Promise<LibShardItem[]> {
  const res = await fetchImpl(libShardUrl(key))
  if (!res.ok) throw new Error(`内置库分片 ${key} 没取到（HTTP ${res.status}）`)
  const raw = await res.json()
  return (Array.isArray(raw) ? raw : []).map((x) => {
    const o = (x ?? {}) as Record<string, unknown>
    return {
      id: String(o.id ?? ''),
      title: String(o.title ?? ''),
      framework: String(o.framework ?? ''),
      tags: Array.isArray(o.tags) ? o.tags.map(String) : [],
      content: String(o.content ?? ''),
    }
  })
}

/**
 * 命中打分：
 * 标题 6 / 标签 4 / 框架 2 / 描述 1；整串命中标题再 +10；标题越短越靠前（同名命中时短标题更像「就是它」）。
 * 多关键词用 AND：每个词都得命中某处，否则搜「开篇 退婚」会捞出所有含开篇的。
 */
export function libScore(it: LibIndexItem, tokens: string[], phrase: string): number {
  const title = it.title.toLowerCase()
  const tagStr = it.tags.join(' ').toLowerCase()
  const desc = it.desc.toLowerCase()
  const fw = it.framework.toLowerCase()
  let s = 0
  for (const t of tokens) {
    let hit = 0
    if (title.includes(t)) hit = 6
    else if (tagStr.includes(t)) hit = 4
    else if (fw.includes(t)) hit = 2
    else if (desc.includes(t)) hit = 1
    if (!hit) return 0
    s += hit
  }
  if (phrase && title.includes(phrase)) s += 10
  s += Math.max(0, 6 - Math.floor(title.length / 6))
  return s
}

export interface LibSearchOpts {
  /** 分类 key；'all' 表示全库 */
  cat?: string
  limit?: number
}

export interface LibSearchResult {
  total: number
  hits: LibIndexItem[]
}

export function searchLib(index: LibIndex, query: string, opts: LibSearchOpts = {}): LibSearchResult {
  const cat = opts.cat ?? 'all'
  const limit = opts.limit ?? 60
  const phrase = query.trim().toLowerCase()
  const tokens = phrase.split(/\s+/).filter(Boolean)
  const pool = cat === 'all' ? index.items : index.items.filter((it) => it.key === cat)
  if (!tokens.length) {
    const hits = [...pool].sort((a, b) => b.len - a.len).slice(0, limit)
    return { total: pool.length, hits }
  }
  const scored: { it: LibIndexItem; s: number }[] = []
  for (const it of pool) {
    const s = libScore(it, tokens, phrase)
    if (s > 0) scored.push({ it, s })
  }
  scored.sort((a, b) => b.s - a.s || b.it.len - a.it.len)
  return { total: scored.length, hits: scored.slice(0, limit).map((x) => x.it) }
}

/** 空搜索时给几个分类入口，按条数降序——条数多说明这一类是这套库的主力 */
export function topCats(index: LibIndex, n = 6): LibCat[] {
  return [...index.cats].sort((a, b) => b.n - a.n).slice(0, n)
}

export function catName(index: LibIndex, key: string): string {
  return index.cats.find((c) => c.key === key)?.name ?? '未分类'
}

/** 收进本项目素材库时打的标记标签，用来判断「这条是不是已经收过」 */
export const LIB_TAG = '内置素材'
export function libTagOf(libId: string) {
  return `lib:${libId}`
}

export function isCollected(rows: { tags?: string[] }[], libId: string): boolean {
  const t = libTagOf(libId)
  return rows.some((r) => (r.tags ?? []).includes(t))
}

/**
 * 内置素材 → 本项目素材行。
 * 正文前面留一行出处（分类 · 框架 · 来源 id），以后想回溯原库或对账有据可查。
 */
export function materialFromLib(
  item: LibIndexItem,
  shard: LibShardItem | undefined,
  ctx: { projectId: ID; order: number; catLabel: string; now: number },
): Omit<MaterialRow, 'id'> {
  const content = shard?.content?.trim() || ''
  const head = `【${ctx.catLabel}${item.framework ? ` · ${item.framework}` : ''}】`
  return {
    projectId: ctx.projectId,
    kind: '桥段',
    title: item.title,
    content: content ? `${head}\n${content}` : head,
    tags: [...item.tags.slice(0, 5), LIB_TAG, libTagOf(item.id)],
    chapterRef: null,
    order: ctx.order,
    createdAt: ctx.now,
    updatedAt: ctx.now,
  }
}
