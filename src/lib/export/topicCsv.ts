import type { Project } from '../../db/types'
import type { BuiltFile } from './types'

/**
 * 选题清单 CSV：给不写小说的人用（制片、运营、老板）。
 *
 * 带 BOM，否则 Excel 打开中文是乱码；字段里出现逗号/换行就整体加引号，
 * 这是最省事也最不容易出错的写法。
 */
const COLUMNS: Array<[string, (p: Project) => string | number]> = [
  ['书名', (p) => p.title],
  ['大类', (p) => p.genreGroup],
  /* 表头跟着界面走：选题页说的是「具体题材」，导出的清单不能又说「子类」 */
  ['具体题材', (p) => p.subGenres.join(' / ')],
  ['频道', (p) => p.channel ?? ''],
  ['一句话卖点', (p) => p.topicLine ?? ''],
  ['简介', (p) => p.pitch ?? ''],
  ['目标字数', (p) => p.targetWords ?? 0],
  ['日更', (p) => p.dailyWords ?? 0],
  ['历史决定', (p) => p.verdict ?? ''],
  ['宇宙', (p) => p.universeId ?? ''],
]

function cell(v: string | number): string {
  const s = String(v ?? '')
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function buildTopicCsv(projects: Project[]): BuiltFile {
  const head = COLUMNS.map((c) => cell(c[0])).join(',')
  const rows = projects.map((p) => COLUMNS.map((c) => cell(c[1](p))).join(','))
  const text = '\uFEFF' + [head, ...rows].join('\r\n') + '\r\n'
  return {
    name: `选题清单-${projects.length}本.csv`,
    mime: 'text/csv;charset=utf-8',
    bytes: new TextEncoder().encode(text),
  }
}