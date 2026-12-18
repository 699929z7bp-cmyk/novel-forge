import { db } from '../../db/db'
import type { ChapterRow, CharacterRow, ForeshadowRow, Project, VolumeRow } from '../../db/types'
import { buildExport, buildVolumeZip, pickChapters } from './build'
import { buildBibleDoc, buildBibleFile, loadBibleInput, type BibleDoc, type BibleFormat } from './bible'
import { buildObsidianZip, buildProjectJson } from './interop'
import { buildChapterPlanCsv, buildChapterPlanMd, type ChapterPlanInput } from './chapterPlan'
import type { BuiltFile, ExportFormat } from './types'

export { buildExport, buildVolumeZip, pickChapters } from './build'
export { buildObsidianZip, buildProjectJson } from './interop'
export { buildChapterPlanCsv, buildChapterPlanMd } from './chapterPlan'
export { buildForeshadowCsv, exportForeshadowsCsv } from './foreshadow'
export {
  buildBibleDoc,
  buildBibleFile,
  bibleToDocx,
  bibleToHtml,
  bibleToMd,
  BIBLE_FORMAT_LABEL,
  loadBibleInput,
} from './bible'
export type { BibleBlock, BibleDoc, BibleFormat, BibleInput, BibleItem, BibleSection } from './bible'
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
export function exportProjectJson(
  project: Project,
  chapters: ChapterRow[],
  volumes: VolumeRow[],
  foreshadows: ForeshadowRow[] = [],
): BuiltFile {
  const file = buildProjectJson(project, chapters, volumes, foreshadows)
  downloadFile(file)
  return file
}

/** 细纲表导出：CSV（表格软件打开）或 Markdown（按卷分段），人物按 id 绑姓名 */
export function exportChapterPlan(
  project: Project,
  chapters: ChapterRow[],
  volumes: VolumeRow[],
  characters: CharacterRow[],
  format: 'csv' | 'md',
): BuiltFile {
  const input: ChapterPlanInput = { project, chapters, volumes, characters }
  const file = format === 'csv' ? buildChapterPlanCsv(input) : buildChapterPlanMd(input)
  downloadFile(file)
  return file
}

/** 验收/提示用：能导出的章数 */
export async function exportableCount(projectId: number): Promise<number> {
  const rows = await db.chapters.where('projectId').equals(projectId).toArray()
  return pickChapters(rows).length
}

/**
 * 设定集导出（D1）：读库 → 建树 → 落盘。
 * 一条设定都没有时抛人话错误，不让用户下载一份只有标题的空文件。
 */
export async function exportSettingBible(
  projectId: number,
  format: BibleFormat,
): Promise<{ file: BuiltFile; doc: BibleDoc }> {
  const input = await loadBibleInput(projectId)
  if (!input) throw new Error('找不到这本书：先回项目库打开一本')
  const doc = buildBibleDoc(input)
  if (!doc.sections.length) throw new Error('还没有设定可导出：先去设定页写一条世界观或名词')
  const file = buildBibleFile(doc, format)
  downloadFile(file)
  return { file, doc }
}
