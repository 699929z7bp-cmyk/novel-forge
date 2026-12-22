/**
 * 关系演进（B11 / C-P2-5）：按章看「关系是在哪一章长出来的」。
 *
 * 关系表只给「现在谁和谁是什么」，给不出「他们原来不是这样」。
 * 而写群像真正要排的是节奏：第 1 章只有师徒，第 3 章才翻脸 —— 这才是张力。
 *
 * 口径三条：
 *   1. 一条关系只按 `sinceChapter` 归档；没标章的单独一桶「未标章」，不猜；
 *   2. 章号超过「这本书现有章数」的，照原号归档并在桶上标记 —— 那是计划中的章，不是错；
 *   3. 同一对人可以出现在多章（先盟友后对立），这是事实，不合并。
 */
import type { CharacterRow, RelationRow } from '../db/types'

export interface TimelineItem {
  id: number
  fromName: string
  toName: string
  type: string
  note: string
  since: number | null
}

export interface TimelineBucket {
  /** null = 未标建立章 */
  chapter: number | null
  items: TimelineItem[]
  /** 章号超出这本书现有章数（计划中的章） */
  planned?: boolean
}

export interface Timeline {
  buckets: TimelineBucket[]
  /** 已标章的关系条数 */
  marked: number
  /** 没标章的关系条数 */
  unmarked: number
  /** 出现过的最大章号 */
  maxChapter: number
  /** 一章里最多有几条（画柱子用，至少 1） */
  busiest: number
  /** 章 → 条数（画横轴的刻度） */
  counts: Map<number, number>
}

export function buildTimeline(chars: CharacterRow[], relations: RelationRow[], chapterTotal = 0): Timeline {
  const nameOf = new Map<number, string>()
  for (const c of chars) if (c.id != null) nameOf.set(Number(c.id), c.name ?? '')

  const byChapter = new Map<number | null, TimelineItem[]>()
  for (const r of relations) {
    const since = typeof r.sinceChapter === 'number' ? r.sinceChapter : null
    const item: TimelineItem = {
      id: Number(r.id ?? 0),
      fromName: nameOf.get(Number(r.fromId)) ?? '（已删除）',
      toName: nameOf.get(Number(r.toId)) ?? '（已删除）',
      type: r.type ?? '',
      note: r.note ?? '',
      since,
    }
    const list = byChapter.get(since)
    if (list) list.push(item)
    else byChapter.set(since, [item])
  }

  const chapters = [...byChapter.keys()].filter((k): k is number => k != null).sort((a, b) => a - b)
  const buckets: TimelineBucket[] = chapters.map((ch) => ({
    chapter: ch,
    items: (byChapter.get(ch) ?? []).sort((a, b) => a.type.localeCompare(b.type, 'zh-Hans-CN')),
    planned: chapterTotal > 0 && ch > chapterTotal,
  }))
  const loose = byChapter.get(null)
  if (loose) buckets.push({ chapter: null, items: loose })

  const counts = new Map<number, number>()
  for (const ch of chapters) counts.set(ch, byChapter.get(ch)?.length ?? 0)
  const maxChapter = chapters.length ? chapters[chapters.length - 1] : 0

  return {
    buckets,
    marked: chapters.reduce((n, ch) => n + (byChapter.get(ch)?.length ?? 0), 0),
    unmarked: loose?.length ?? 0,
    maxChapter,
    busiest: Math.max(1, ...chapters.map((ch) => byChapter.get(ch)?.length ?? 0)),
    counts,
  }
}
