/**
 * 伏笔簿导出：一张 CSV 表，交给编辑时「哪些坑还没填」不会人间蒸发。
 *
 * 之前所有导出通道（设定集 / 项目 JSON / Obsidian / 正文 / 细纲）都没有伏笔，
 * 交接出去等于把唯一记录「未兑现承诺」的账本留在了本机。
 * 这里只做中文表头 + 固定字段，不引入 CSV 库，字段里有逗号/引号/换行按 RFC 4180 转义。
 */
import type { ForeshadowRow, VolumeRow } from '../../db/types'
import { chapterVolume, volumeLabel } from '../volumes'
import { foreshadowState, stateLabel, overdueBy } from '../foreshadow'
import type { BuiltFile } from './types'

/**
 * 与 relations.ts（人物清单 / 关系表）同一套：同一个 cell 转义、同一个文件名风格、
 * 同样以 BOM + 行尾 CRLF 收尾 —— 三张表交给编辑时是同一个开箱体验（X6）。
 */
const safe = (s: string): string =>
  s
    .replace(/[\\/:*?"<>|\r\n\t]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60) || '伏笔簿'

const stamp = (): string => {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`
}

const cell = (v: unknown): string => {
  const s = v == null ? '' : String(v)
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** 页头显示顺序与界面一致：状态 → 内容 → 埋点 → 计划回收 → 实际回收 → 卷 → 思路 */
export function buildForeshadowCsv(
  rows: ForeshadowRow[],
  volumes: VolumeRow[],
  progress: number,
  projectTitle = '',
): BuiltFile {
  const head = ['状态', '伏笔内容', '埋点章', '计划回收章', '实际回收章', '逾期章数', '所属卷', '回收思路']
  const lines = [head.map(cell).join(',')]

  const sorted = [...rows].sort((a, b) => {
    const rank = (f: ForeshadowRow) => (foreshadowState(f, progress) === 'late' ? 0 : f.resolved ? 2 : 1)
    const r = rank(a) - rank(b)
    if (r !== 0) return r
    return (a.planChapter ?? 99999) - (b.planChapter ?? 99999)
  })

  for (const f of sorted) {
    const state = foreshadowState(f, progress)
    const vol = chapterVolume(volumes, f.plantChapter ?? 0)
    lines.push(
      [
        stateLabel(state),
        f.content ?? '',
        f.plantChapter ?? '',
        f.planChapter ?? '',
        f.resolvedChapter ?? '',
        overdueBy(f, progress),
        vol ? volumeLabel(vol) : '',
        f.note ?? '',
      ]
        .map(cell)
        .join(','),
    )
  }

  // BOM 让 Excel 直接认 UTF-8 中文，不会开出来一片乱码；结尾补一个换行，与人物清单一致
  const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(lines.join('\r\n') + '\r\n')])
  return {
    name: `${safe(projectTitle)}-伏笔簿-第${progress}章-${stamp()}.csv`,
    bytes,
    mime: 'text/csv;charset=utf-8',
  }
}

/** 页面上的「导出伏笔表 CSV」直接调这个：生成 + 落盘 */
export function exportForeshadowsCsv(
  rows: ForeshadowRow[],
  volumes: VolumeRow[],
  progress: number,
  projectTitle = '',
): BuiltFile {
  const file = buildForeshadowCsv(rows, volumes, progress, projectTitle)
  const view = new Uint8Array(file.bytes)
  const blob = new Blob([view.buffer as ArrayBuffer], { type: file.mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  return file
}
