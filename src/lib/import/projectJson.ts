/**
 * JSON 回导：把导出去的 project.json 再吃回来。
 *
 * 格式以 export/interop.ts 的 buildProjectJson 为准（`project` + `chapters[].content`），
 * 不做「尽力猜」——猜错的代价是把别人的书改坏。旧版 `book`/`body` 也认，兼容自己导过的老文件。
 */
export interface ImportedProject {
  title: string
  genreGroup: string
  subGenres: string[]
  channel?: string
  topicLine?: string
  pitch?: string
  targetWords: number
  chapterWords?: number
  dailyWords: number
  chapters: Array<{ index: number; title: string; body: string; status: 'draft' | 'done' }>
}

export type ImportResult = { ok: true; data: ImportedProject } | { ok: false; reason: string }

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const num = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0)

export function parseProjectJson(text: string): ImportResult {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, reason: '不是合法 JSON，可能复制时少了括号' }
  }
  if (!raw || typeof raw !== 'object') return { ok: false, reason: '顶层不是对象' }
  const o = raw as Record<string, unknown>
  if (o.schema !== 1 && o.schema !== '1') return { ok: false, reason: '不是墨稿 schema:1 的导出文件' }
  const book = (o.project ?? o.book) as Record<string, unknown> | undefined
  if (!book || !str(book.title).trim()) return { ok: false, reason: '缺少书名' }

  const list = Array.isArray(o.chapters) ? o.chapters : []
  const chapters = list
    .filter((c): c is Record<string, unknown> => !!c && typeof c === 'object')
    .map((c) => {
      const body = str(c.content ?? c.body)
      return {
        index: num(c.index),
        title: str(c.title).trim() || `第 ${num(c.index) || 1} 章`,
        body,
        status: body.trim() ? ('done' as const) : ('draft' as const),
      }
    })
    .sort((a, b) => a.index - b.index)

  const subs = Array.isArray(book.subGenres) ? book.subGenres.filter((x): x is string => typeof x === 'string') : []

  return {
    ok: true,
    data: {
      title: str(book.title).trim().slice(0, 60),
      genreGroup: str(book.genreGroup) || str(book.genre) || '其他',
      subGenres: subs,
      channel: str(book.channel) || undefined,
      topicLine: str(book.topicLine) || undefined,
      pitch: str(book.pitch) || undefined,
      targetWords: num(book.targetWords),
      chapterWords: num(book.chapterWords) || undefined,
      dailyWords: num(book.dailyWords),
      chapters,
    },
  }
}