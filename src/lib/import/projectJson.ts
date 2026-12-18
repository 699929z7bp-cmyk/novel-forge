/**
 * JSON 回导：把导出去的 project.json 再吃回来。
 *
 * 支持两种格式：
 * 1. `kind: 'project'` —— 墨稿「单本导出」的完整备份（project + data 各表）；
 * 2. `schema: 1` —— 互操作格式（project/book + chapters[].content），旧版 `book`/`body` 也认。
 *
 * 不做「尽力猜」——猜错的代价是把别人的书改坏。
 */
import type { DirectionProfile, ID } from '../../db/types'
import { PROJECT_BUNDLE_TABLES } from '../projectTables'

export interface ImportedChapter {
  index: number
  title: string
  body: string
  status: 'draft' | 'done'
  goal?: string
  conflict?: string
  hookType?: string
  pleasureType?: string
  wordTarget?: number
  characterIds?: ID[]
  tags?: string[]
  sideLine?: string
  viewpoint?: string
  writtenAt?: number
  storyDay?: number
}

export type ImportedDirection = Omit<DirectionProfile, 'projectId'>

export type ImportedRow = Record<string, unknown>

export interface ImportedProject {
  format: 'project' | 'interop'
  title: string
  genreGroup: string
  subGenres: string[]
  tags?: string[]
  channel?: string
  topicLine?: string
  pitch?: string
  pitchChecks?: string[]
  targetWords: number
  chapterWords?: number
  dailyWords: number
  verdict?: string
  verdictNote?: string
  alternatives?: string[]
  chapters: ImportedChapter[]
  /** 仅 kind:'project' 带这些表 */
  direction?: ImportedDirection
  characters?: ImportedRow[]
  volumes?: ImportedRow[]
  /** 项目行的 gid：同一个包再导一次时认这本书，不再新建 */
  gid?: string
  /** 原始项目行，交给全表导入器按字段补默认值 */
  projectRow?: ImportedRow
  /** kind:'project' 的全表数据；键是表名，值是原始行（含 gid / 各表引用） */
  tables: Record<string, ImportedRow[]>
  /** 该版本暂不导入的表（英文表名，调用方翻成中文提示） */
  skipped: string[]
}

export type ImportResult = { ok: true; data: ImportedProject } | { ok: false; reason: string }

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const num = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0)
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

/** 这些表本轮全部导入；版本 2 之后不再有「暂不导入」的表。 */
const SUPPORTED_TABLES = PROJECT_BUNDLE_TABLES

function pickDirection(raw: unknown): ImportedDirection | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const d = raw as Record<string, unknown>
  return {
    pov: str(d.pov),
    structure: str(d.structure),
    tone: str(d.tone),
    style: str(d.style),
    mainPleasure: str(d.mainPleasure),
    mainHook: str(d.mainHook),
    likeWhat: str(d.likeWhat),
    different: str(d.different),
    oneLine: str(d.oneLine),
    discipline: list(d.discipline),
    note: str(d.note),
    updatedAt: num(d.updatedAt),
  }
}

export function parseProjectJson(text: string): ImportResult {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, reason: '不是合法 JSON，可能复制时少了括号' }
  }
  if (!raw || typeof raw !== 'object') return { ok: false, reason: '顶层不是对象' }
  const o = raw as Record<string, unknown>

  const isProject = o.kind === 'project'
  if (!isProject && o.schema !== 1 && o.schema !== '1') {
    return { ok: false, reason: '不是墨稿的项目备份（kind:project），也不是 schema:1 的互操作文件' }
  }

  const book = (o.project ?? o.book) as Record<string, unknown> | undefined
  if (!book || !str(book.title).trim()) return { ok: false, reason: '缺少书名' }

  const data = (isProject && o.data && typeof o.data === 'object' ? o.data : {}) as Record<string, unknown>
  const chapterSrc = isProject ? data.chapters : o.chapters
  const listRaw = Array.isArray(chapterSrc) ? chapterSrc : []
  const chapters = listRaw
    .filter((c): c is Record<string, unknown> => !!c && typeof c === 'object')
    .map((c) => {
      const body = str(c.content ?? c.body)
      return {
        index: num(c.index),
        title: str(c.title).trim() || `第 ${num(c.index) || 1} 章`,
        body,
        status: body.trim() ? ('done' as const) : ('draft' as const),
        goal: str(c.goal) || undefined,
        conflict: str(c.conflict) || undefined,
        hookType: str(c.hookType) || undefined,
        pleasureType: str(c.pleasureType) || undefined,
        wordTarget: num(c.wordTarget) || undefined,
        characterIds: Array.isArray(c.characterIds)
          ? c.characterIds.map((x) => Number(x)).filter((x) => Number.isFinite(x))
          : undefined,
        tags: list(c.tags),
        sideLine: str(c.sideLine) || undefined,
        viewpoint: str(c.viewpoint) || undefined,
        storyDay: num(c.storyDay) || undefined,
        writtenAt: num(c.writtenAt) || undefined,
      }
    })
    .sort((a, b) => a.index - b.index)

  const rowsOf = (name: string): ImportedRow[] => {
    const v = data[name]
    return Array.isArray(v) ? v.filter((x): x is ImportedRow => !!x && typeof x === 'object') : []
  }
  const tables: Record<string, ImportedRow[]> = {}
  for (const name of PROJECT_BUNDLE_TABLES) tables[name] = rowsOf(name)

  const skipped = isProject
    ? Object.keys(data).filter(
        (name) =>
          !(SUPPORTED_TABLES as readonly string[]).includes(name) &&
          Array.isArray(data[name]) &&
          (data[name] as unknown[]).length > 0,
      )
    : []

  return {
    ok: true,
    data: {
      format: isProject ? 'project' : 'interop',
      title: str(book.title).trim().slice(0, 60),
      genreGroup: str(book.genreGroup) || str(book.genre) || '其他',
      subGenres: list(book.subGenres),
      tags: list(book.tags),
      channel: str(book.channel) || undefined,
      topicLine: str(book.topicLine) || undefined,
      pitch: str(book.pitch) || undefined,
      pitchChecks: list(book.pitchChecks),
      targetWords: num(book.targetWords),
      chapterWords: num(book.chapterWords) || undefined,
      dailyWords: num(book.dailyWords),
      verdict: str(book.verdict) || undefined,
      verdictNote: str(book.verdictNote) || undefined,
      alternatives: list(book.alternatives),
      chapters,
      direction: isProject ? pickDirection(rowsOf('direction')[0]) : undefined,
      characters: isProject ? rowsOf('characters') : undefined,
      volumes: isProject
        ? rowsOf('volumes')
        : Array.isArray(o.volumes)
          ? o.volumes.filter((x): x is ImportedRow => !!x && typeof x === 'object')
          : undefined,
      gid: isProject ? str(book.gid) || undefined : undefined,
      projectRow: isProject ? (book as ImportedRow) : undefined,
      tables,
      skipped,
    },
  }
}
