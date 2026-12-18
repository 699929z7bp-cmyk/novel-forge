import type { ChapterRow, CharacterRow, Project, VolumeRow } from '../../db/types'
import { groupByVolume, volumeLabel, volumeRange } from '../volumes'
import type { BuiltFile } from './types'

const enc = new TextEncoder()

const safe = (s: string): string =>
  s
    .replace(/[\\/:*?"<>|\r\n\t]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60) || '未命名作品'

const stamp = (): string => {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`
}

export interface ChapterPlanInput {
  project: Project
  chapters: ChapterRow[]
  volumes: VolumeRow[]
  characters: CharacterRow[]
}

const STATUS_LABEL: Record<string, string> = { draft: '草稿', done: '定稿' }

/** 细纲表列：顺序固定，CSV 与 Markdown 共用一套字段口径 */
const COLUMNS: Array<[string, (c: ChapterRow, nameOf: (id: number) => string) => string]> = [
  ['章号', (c) => String(c.index)],
  ['标题', (c) => c.title || ''],
  ['故事天', (c) => (c.storyDay == null ? '' : String(c.storyDay))],
  ['本章目标', (c) => c.goal || ''],
  ['核心冲突', (c) => c.conflict || ''],
  ['钩子', (c) => c.hookType || ''],
  ['爽点', (c) => c.pleasureType || ''],
  ['出场人物', (c, nameOf) => c.characterIds.map(nameOf).filter(Boolean).join('、')],
  ['支线', (c) => c.sideLine || ''],
  ['视角', (c) => c.viewpoint || ''],
  ['标签', (c) => (c.tags ?? []).join('、')],
  ['目标字数', (c) => String(c.wordTarget ?? 0)],
  ['状态', (c) => STATUS_LABEL[c.status] ?? c.status],
]

/** 人物 id → 姓名；匹配不上的 id 留空，不报错 */
function nameOfFactory(characters: CharacterRow[]): (id: number) => string {
  return (id) => characters.find((c) => c.id === id)?.name ?? ''
}

function csvCell(v: string): string {
  const s = v ?? ''
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** Markdown 表格单元格：竖线转义，换行压成空格，避免把表格撑断 */
function mdCell(v: string): string {
  return (v ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim()
}

/** 校验：一章细纲都没有时，不给用户一份只有表头的空文件 */
function assertRows(chapters: ChapterRow[]): ChapterRow[] {
  const rows = [...chapters].sort((a, b) => a.index - b.index)
  if (!rows.length) throw new Error('还没有细纲可导出：先去细纲页新增一章')
  return rows
}

/**
 * 细纲表 CSV：带 BOM（否则 Excel 打开中文乱码）；字段含逗号 / 换行整体加引号。
 * 「卷」列便于在表格软件里按卷筛选、透视。
 */
export function buildChapterPlanCsv(input: ChapterPlanInput): BuiltFile {
  const rows = assertRows(input.chapters)
  const nameOf = nameOfFactory(input.characters)
  const groups = groupByVolume(rows, input.volumes)

  const head = ['卷', ...COLUMNS.map(([label]) => csvCell(label))].join(',')
  const body: string[] = []
  for (const g of groups) {
    const volName = g.volume ? volumeLabel(g.volume) : '未分卷'
    for (const c of g.chapters) {
      const cells = COLUMNS.map(([, pick]) => csvCell(pick(c, nameOf)))
      body.push([csvCell(volName), ...cells].join(','))
    }
  }
  const text = '\uFEFF' + [head, ...body].join('\r\n') + '\r\n'

  return {
    name: `${safe(input.project.title || '未命名作品')}-细纲-${stamp()}.csv`,
    mime: 'text/csv;charset=utf-8',
    bytes: enc.encode(text),
  }
}

/**
 * 细纲表 Markdown：按卷分段，卷标题带区间；未分卷单独成段。
 * 适合贴进文档、交给编辑或再加工。
 */
export function buildChapterPlanMd(input: ChapterPlanInput): BuiltFile {
  const rows = assertRows(input.chapters)
  const nameOf = nameOfFactory(input.characters)
  const groups = groupByVolume(rows, input.volumes)

  const out: string[] = [`# ${input.project.title || '未命名作品'} 细纲`, '', `共 ${rows.length} 章`, '']
  for (const g of groups) {
    const volName = g.volume ? `${volumeLabel(g.volume)}（${volumeRange(g.volume)}）` : '未分卷'
    out.push(`## ${volName}`, '')
    out.push(`| ${COLUMNS.map(([label]) => label).join(' | ')} |`)
    out.push(`| ${COLUMNS.map(() => '---').join(' | ')} |`)
    for (const c of g.chapters) {
      const cells = COLUMNS.map(([, pick]) => mdCell(pick(c, nameOf)))
      out.push(`| ${cells.join(' | ')} |`)
    }
    out.push('')
  }

  return {
    name: `${safe(input.project.title || '未命名作品')}-细纲-${stamp()}.md`,
    mime: 'text/markdown;charset=utf-8',
    bytes: enc.encode(out.join('\n')),
  }
}
