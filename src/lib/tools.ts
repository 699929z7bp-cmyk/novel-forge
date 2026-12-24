/**
 * 工具台索引的加载（`public/library/tools.json`，由 scripts/build-tools.mjs 生成）。
 *
 * 为什么要单独一份：算「这条模板有几个空」必须读正文，而正文在 36 个分片里（3.7MB）。
 * 为点开素材页就扫一遍全库不划算，所以构建期扫一次，落成 100KB 的索引，进工具台才拉。
 *
 * 用到的正文仍然走 lib/library.ts 的分片缓存 —— 和素材页、正文页同一份，不重复下载。
 */
import { loadLibShard, type LibShardItem } from './library'

export interface ToolItem {
  id: string
  /** 分片 key（= 分类 key），取正文时用它定位 */
  key: string
  cat: string
  title: string
  fw: string
  desc: string
  len: number
  /** 要填的空（已去重，按正文出现顺序） */
  holes: string[]
}

export interface ToolIndex {
  v: number
  built: string
  tools: ToolItem[]
}

let cache: ToolIndex | null = null
let inflight: Promise<ToolIndex> | null = null
const shards = new Map<string, LibShardItem[]>()

export function loadTools(): Promise<ToolIndex> {
  if (cache) return Promise.resolve(cache)
  if (inflight) return inflight
  const base = import.meta.env.BASE_URL || '/'
  inflight = fetch(`${base}library/tools.json`)
    .then((r) => {
      if (!r.ok) throw new Error(`工具索引 ${r.status}`)
      return r.json() as Promise<ToolIndex>
    })
    .then((j) => {
      cache = j
      inflight = null
      return j
    })
    .catch((e) => {
      inflight = null
      throw e
    })
  return inflight
}

/** 工具正文：按分类分片取一次，之后走缓存 */
export async function toolBody(t: ToolItem): Promise<string> {
  let rows = shards.get(t.key)
  if (!rows) {
    rows = await loadLibShard(t.key)
    shards.set(t.key, rows)
  }
  return rows.find((x) => x.id === t.id)?.content ?? ''
}

/** 分类计数：给筛选 chip 用，按数量从多到少 */
export function toolCats(tools: ToolItem[]): { cat: string; n: number }[] {
  const m = new Map<string, number>()
  for (const t of tools) m.set(t.cat, (m.get(t.cat) ?? 0) + 1)
  return [...m.entries()].map(([cat, n]) => ({ cat, n })).sort((a, b) => b.n - a.n)
}

/** 搜索：标题、说明、分类、空名都能命中（作者常常记得「那个填主角名的模板」） */
export function searchTools(tools: ToolItem[], q: string, limit = 40): ToolItem[] {
  const t = q.trim()
  if (!t) return tools.slice(0, limit)
  const low = t.toLowerCase()
  return tools
    .filter(
      (x) =>
        x.title.includes(t) ||
        x.desc.includes(t) ||
        x.cat.includes(t) ||
        x.holes.some((h) => h.includes(t)) ||
        x.title.toLowerCase().includes(low),
    )
    .slice(0, limit)
}
