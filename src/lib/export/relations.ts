/**
 * 人物 / 关系导出（B10 / C-P1-9）。
 *
 * 之前的关系图、关系表、人物档案三样都只能在本机看：
 * 编辑要「谁和谁是什么关系」，只能截图；要人物小传，只能一条条复制。
 * 这里给两条 CSV —— 和伏笔簿、细纲一个口径（中文表头 + BOM，Excel 双击不乱码）。
 */
import type { CharacterRow, RelationRow } from '../../db/types'
import type { BuiltFile } from './types'

const enc = new TextEncoder()

const cell = (v: unknown): string => {
  const s = v == null ? '' : String(v)
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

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

const toFile = (name: string, lines: string[]): BuiltFile => ({
  name,
  mime: 'text/csv;charset=utf-8',
  // BOM 让 Excel 直接认 UTF-8 中文
  bytes: enc.encode('\uFEFF' + lines.join('\r\n') + '\r\n'),
})

/** 人物档案的列：顺序与卡片上的 14 个字段一致（名字在前，三件套紧跟） */
export const CHAR_CSV_COLUMNS: [string, (c: CharacterRow) => string][] = [
  ['姓名', (c) => c.name ?? ''],
  ['别名 / 称呼', (c) => (c.aliases ?? []).join('、')],
  ['功能位', (c) => c.role ?? ''],
  ['想要什么', (c) => c.want ?? ''],
  ['阻碍是什么', (c) => c.obstacle ?? ''],
  ['与主角的关系变化曲线', (c) => c.relationCurve ?? ''],
  ['外貌形象', (c) => c.appearance ?? ''],
  ['性格', (c) => c.personality ?? ''],
  ['口头禅 / 语言习惯', (c) => c.catchphrase ?? ''],
  ['信物 / 随身物', (c) => c.keepsake ?? ''],
  ['背景小传', (c) => c.background ?? ''],
  ['人物弧光', (c) => c.arc ?? ''],
  ['阵营', (c) => c.faction ?? ''],
  ['计划首次出场章', (c) => (c.firstChapter == null ? '' : String(c.firstChapter))],
]

/** 正文实测的三列：手填的是计划，这三列是事实（B1 起页面就是这么显示的） */
export interface CharMeasured {
  firstSeen: number | null
  hitCount: number
  /** 在多少个「章卡的本章登场」里挂着他 */
  chapterCount: number
}

/**
 * 人物清单 CSV：14 个档案字段 + 实测三列（正文首现 / 正文次数 / 出场章数）。
 * 实测三列放在最后，不动 14 字段的顺序 —— 编辑按列挑也顺手。
 */
export function buildCharacterListCsv(
  rows: CharacterRow[],
  projectTitle: string,
  measured?: Map<number, CharMeasured>,
): BuiltFile {
  if (!rows.length) throw new Error('还没有人物可导出：先在档案区加一个')
  const head = [...CHAR_CSV_COLUMNS.map(([label]) => label), '正文首现章', '正文次数', '出场章数']
  const lines = [head.map(cell).join(',')]
  for (const c of rows) {
    const m = c.id != null ? measured?.get(Number(c.id)) : undefined
    lines.push(
      [
        ...CHAR_CSV_COLUMNS.map(([, pick]) => pick(c)),
        m?.firstSeen == null ? '' : String(m.firstSeen),
        m ? String(m.hitCount) : '',
        m ? String(m.chapterCount) : '',
      ]
        .map(cell)
        .join(','),
    )
  }
  return toFile(`${safe(projectTitle)}-人物清单-${stamp()}.csv`, lines)
}

/**
 * 关系表 CSV：from / to / type / sinceChapter / note，一行一条。
 * 名字解析不到的 id 留空而不报错（人物被删进回收站时会出现这种边）。
 */
export function buildRelationsCsv(
  rows: RelationRow[],
  nameOf: (id: number) => string,
  projectTitle: string,
): BuiltFile {
  if (!rows.length) throw new Error('还没有关系可导出：先在关系区连一条线')
  const head = ['从', '到', '关系类型', '建立章', '备注']
  const lines = [head.map(cell).join(',')]
  const sorted = [...rows].sort(
    (a, b) =>
      nameOf(a.fromId).localeCompare(nameOf(b.fromId), 'zh-Hans-CN') ||
      nameOf(a.toId).localeCompare(nameOf(b.toId), 'zh-Hans-CN') ||
      (a.sinceChapter ?? 99999) - (b.sinceChapter ?? 99999),
  )
  for (const r of sorted) {
    lines.push([nameOf(r.fromId), nameOf(r.toId), r.type ?? '', r.sinceChapter ?? '', r.note ?? ''].map(cell).join(','))
  }
  return toFile(`${safe(projectTitle)}-关系表-${stamp()}.csv`, lines)
}
