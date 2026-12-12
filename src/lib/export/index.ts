import { db } from '../../db/db'
import type { ChapterRow, Project, VolumeRow } from '../../db/types'
import { buildExport, buildVolumeZip, pickChapters } from './build'
import { buildObsidianZip, buildProjectJson } from './interop'
import type { BuiltFile, ExportFormat } from './types'

export { buildExport, buildVolumeZip, pickChapters } from './build'
export { buildObsidianZip, buildProjectJson } from './interop'
export { precheckExport } from './precheck'
export type { PrecheckIssue, PrecheckCode, PrecheckLevel } from './precheck'
export { verifyEpub } from './epub'
export type { BuiltFile, ExportChapter, ExportFormat, ExportMeta } from './types'

export function downloadFile(file: BuiltFile): void {
  const view = new Uint8Array(file.bytes)
  const blob = new Blob([view.buffer as ArrayBuffer], { type: file.mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** 正文页按钮直接调这个：生成 + 落盘，失败抛人话错误 */
export function exportManuscript(project: Project, chapters: ChapterRow[], format: ExportFormat): BuiltFile {
  const file = buildExport(project, chapters, format)
  downloadFile(file)
  return file
}

/** 按卷打包：每卷一个 txt，最后一个 zip 收走 */
export function exportVolumeZip(project: Project, chapters: ChapterRow[], volumes: VolumeRow[]): BuiltFile {
  const file = buildVolumeZip(project, chapters, volumes)
  downloadFile(file)
  return file
}

/** Obsidian 分章包：一章一个 .md + 索引，一个 zip 收走 */
export function exportObsidianZip(project: Project, chapters: ChapterRow[]): BuiltFile {
  const file = buildObsidianZip(project, chapters)
  downloadFile(file)
  return file
}

/** 单本 JSON：不含本地 id，给外部工具读 */
export function exportProjectJson(project: Project, chapters: ChapterRow[], volumes: VolumeRow[]): BuiltFile {
  const file = buildProjectJson(project, chapters, volumes)
  downloadFile(file)
  return file
}

/** 验收/提示用：能导出的章数 */
export async function exportableCount(projectId: number): Promise<number> {
  const rows = await db.chapters.where('projectId').equals(projectId).toArray()
  return pickChapters(rows).length
}
