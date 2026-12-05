import type { ChapterRow, Project } from '../../db/types'
import { buildDocx } from './docx'
import { buildEpub, verifyEpub } from './epub'
import type { BuiltFile, ExportChapter, ExportFormat } from './types'

const enc = new TextEncoder()

/** 文件名里不能出现的字符统一换掉；Windows 上 : ? * 尤其致命 */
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

/** 只导有正文的章；章号保留原 index，跳过空章也不会把「第 6 章」写成「第 5 章」 */
export function pickChapters(chapters: ChapterRow[]): ExportChapter[] {
  return [...chapters]
    .filter((c) => c.content && c.content.trim().length > 0)
    .sort((a, b) => a.index - b.index)
    .map((c) => ({ num: c.index, title: c.title || '', text: c.content }))
}

function buildTxt(title: string, chapters: ExportChapter[]): string {
  const lines: string[] = [title, '']
  for (const c of chapters) {
    lines.push(`第 ${c.num} 章${c.title ? '　' + c.title : ''}`, '')
    lines.push(
      c.text
        .replace(/\r\n/g, '\n')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .join('\n\n'),
    )
    lines.push('')
  }
  // BOM：Windows 记事本与部分老阅读器靠它认 UTF-8
  return '\uFEFF' + lines.join('\n')
}

function buildMd(title: string, chapters: ExportChapter[]): string {
  const out: string[] = [`# ${title}`, '']
  for (const c of chapters) {
    out.push(`## 第 ${c.num} 章${c.title ? '　' + c.title : ''}`, '')
    out.push(
      c.text
        .replace(/\r\n/g, '\n')
        .split(/\n+/)
        .map((l) => l.trim())
        .filter(Boolean)
        .join('\n\n'),
      '',
    )
  }
  return out.join('\n')
}

/**
 * 生成导出文件（纯函数，不碰 DOM，可命令行验证）。
 * EPUB 先自检再返回：宁可报错，也不把打不开的电子书交给用户。
 */
export function buildExport(project: Project, chapters: ChapterRow[], format: ExportFormat): BuiltFile {
  const picked = pickChapters(chapters)
  if (!picked.length) throw new Error('还没有正文可导出：先去 ⑦ 正文写一章')
  const title = project.title || '未命名作品'
  const meta = { title, author: '' }
  const base = `${safe(title)}-${stamp()}`

  switch (format) {
    case 'txt':
      return { name: base + '.txt', bytes: enc.encode(buildTxt(title, picked)), mime: 'text/plain;charset=utf-8' }
    case 'md':
      return { name: base + '.md', bytes: enc.encode(buildMd(title, picked)), mime: 'text/markdown;charset=utf-8' }
    case 'docx':
      return {
        name: base + '.docx',
        bytes: buildDocx(meta, picked),
        mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }
    case 'epub': {
      const bytes = buildEpub(meta, picked)
      const bad = verifyEpub(bytes)
      if (bad) throw new Error('EPUB 自检没过：' + bad)
      return { name: base + '.epub', bytes, mime: 'application/epub+zip' }
    }
  }
}
