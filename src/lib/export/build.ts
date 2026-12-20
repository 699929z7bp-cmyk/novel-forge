import type { ChapterRow, Project, VolumeRow } from '../../db/types'
import { countWords, countWordsNoPunct } from '../rules'
import { chapterRange, groupByVolume } from '../volumes'
import { buildDocx } from './docx'
import { buildEpub, verifyEpub } from './epub'
import type { BuiltFile, ExportChapter, ExportFormat } from './types'
import { zipStore } from './zip'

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

/** 章节正文行（不含书名 / 卷纲头），单文件 TXT 与分卷 TXT 共用一套段落口径 */
function chapterLines(chapters: ExportChapter[]): string[] {
  const lines: string[] = []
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
  return lines
}

/** 末尾统计行：投稿时编辑第一个问的就是「多少字」，两种口径都写清楚 */
function tailStats(chapters: ExportChapter[]): string[] {
  const withPunct = chapters.reduce((n, c) => n + countWords(c.text), 0)
  const noPunct = chapters.reduce((n, c) => n + countWordsNoPunct(c.text), 0)
  return [
    '（全书完）',
    `全书共 ${chapters.length} 章，${withPunct.toLocaleString('zh-CN')} 字（含标点），${noPunct.toLocaleString('zh-CN')} 字（不含标点）`,
  ]
}

function buildTxt(title: string, chapters: ExportChapter[]): string {
  const lines: string[] = [title, '', ...chapterLines(chapters), ...tailStats(chapters)]
  // BOM：Windows 记事本与部分老阅读器靠它认 UTF-8
  return '\uFEFF' + lines.join('\n')
}

/** 卷纲头：卷名 + 区间 + 四件事与次要字段（空字段不占位）；只挂在分卷 TXT 卷首 */
function volumeHeader(v: VolumeRow): string[] {
  const lines: string[] = []
  const r = chapterRange(v)
  lines.push(`第 ${v.index} 卷${v.title ? '　' + v.title : ''}`)
  lines.push(r ? `区间：第 ${r.from}–${r.to} 章` : '区间：还没标章范围')
  const dayFrom = Number(v.storyDayFrom)
  const dayTo = Number(v.storyDayTo)
  const dayRange =
    Number.isFinite(dayFrom) && Number.isFinite(dayTo) && v.storyDayFrom != null && v.storyDayTo != null
      ? `故事第 ${Math.min(dayFrom, dayTo)}–${Math.max(dayFrom, dayTo)} 天`
      : ''
  const tagText = (v.tags ?? []).map((t) => String(t ?? '').trim()).filter(Boolean).join('、')
  const fields: [string, unknown][] = [
    ['目标', v.goal],
    ['冲突', v.conflict],
    ['高潮', v.climax],
    ['钩子', v.hook],
    ['副线', v.sideLines],
    ['标签', tagText],
    ['故事跨度', dayRange],
  ]
  for (const [k, val] of fields) {
    const t = String(val ?? '').replace(/\r\n/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean).join('\n')
    if (t) lines.push(`${k}：${t}`)
  }
  return lines
}

function buildVolumeTxt(volume: VolumeRow, chapters: ExportChapter[]): string {
  const lines: string[] = [...volumeHeader(volume), '', '——————————————', '', ...chapterLines(chapters)]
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
  const withPunct = chapters.reduce((n, c) => n + countWords(c.text), 0)
  const noPunct = chapters.reduce((n, c) => n + countWordsNoPunct(c.text), 0)
  out.push('---', '', `全书共 ${chapters.length} 章 · ${withPunct.toLocaleString('zh-CN')} 字（含标点）/ ${noPunct.toLocaleString('zh-CN')} 字（不含标点）`)
  return out.join('\n')
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * 单文件 HTML：一个 .html 里把目录和全书都装下，双击就能读、能打印，
 * 丢到任何静态空间就是个网页版。不带 JS、不带外链，断网也能开。
 */
function buildHtml(title: string, chapters: ExportChapter[]): string {
  const words = chapters.reduce((n, c) => n + countWords(c.text), 0)
  const rawWords = chapters.reduce((n, c) => n + countWordsNoPunct(c.text), 0)
  const toc = chapters
    .map((c) => `      <li><a href="#ch-${c.num}">第 ${c.num} 章${c.title ? '　' + escapeHtml(c.title) : ''}</a></li>`)
    .join('\n')
  const body = chapters
    .map((c) => {
      const paras = c.text
        .replace(/\r\n/g, '\n')
        .split(/\n+/)
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => `        <p>${escapeHtml(l)}</p>`)
        .join('\n')
      return [
        `    <section id="ch-${c.num}">`,
        `      <h2>第 ${c.num} 章${c.title ? '　' + escapeHtml(c.title) : ''}</h2>`,
        paras,
        '      <p class="back"><a href="#toc">↑ 目录</a></p>',
        '    </section>',
      ].join('\n')
    })
    .join('\n\n')

  const css = [
    ':root{color-scheme:light dark}',
    '*{box-sizing:border-box}',
    'body{margin:0;background:#faf8f4;color:#1f1d1a;font-family:"Songti SC","Noto Serif SC",Georgia,"Times New Roman",serif;line-height:1.95;-webkit-text-size-adjust:100%}',
    'main{max-width:38rem;margin:0 auto;padding:3rem 1.25rem 6rem}',
    'header{border-bottom:1px solid #e3ddd2;padding-bottom:1.5rem;margin-bottom:2rem}',
    'h1{font-size:clamp(1.5rem,5vw,1.9rem);margin:0 0 .5rem;letter-spacing:.02em}',
    '.meta{font-size:.8rem;color:#6b655c}',
    'nav ol{list-style:none;padding:0;margin:0}',
    'nav li{margin:.35rem 0}',
    'nav a{color:#0f6b62;text-decoration:none;font-size:.95rem}',
    'nav a:hover{text-decoration:underline}',
    'section{margin-top:3.5rem}',
    'h2{font-size:1.15rem;margin:0 0 1.25rem;padding-bottom:.5rem;border-bottom:1px solid #e3ddd2}',
    'p{margin:0 0 1rem;text-indent:2em;font-size:1.02rem}',
    'p.back{text-indent:0;text-align:right;font-size:.75rem;margin-top:2rem}',
    'p.back a{color:#6b655c;text-decoration:none}',
    '@media (prefers-color-scheme:dark){body{background:#14120e;color:#e8e2d5}header,h2{border-color:#312d26}.meta,p.back a{color:#a09889}nav a{color:#4cb8a8}}',
    '@media print{body{background:#fff;color:#000}nav{display:none}p.back{display:none}section{break-before:page}}',
  ].join('')

  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(title)}</title>`,
    `<style>${css}</style>`,
    '</head>',
    '<body>',
    '<main>',
    '<header>',
    `<h1>${escapeHtml(title)}</h1>`,
    `<div class="meta">${chapters.length} 章 · ${words.toLocaleString('zh-CN')} 字（含标点） · ${rawWords.toLocaleString('zh-CN')} 字（不含标点）</div>`,
    '</header>',
    '<nav id="toc">',
    '<ol>',
    toc,
    '</ol>',
    '</nav>',
    body,
    '</main>',
    '</body>',
    '</html>',
  ].join('\n')
}

/**
 * 按卷打包：一卷一个 TXT，装进一个 ZIP。
 * 浏览器一次下多个文件会被拦，所以不逐个下载，直接给一个包。
 */
export function buildVolumeZip(project: Project, chapters: ChapterRow[], volumes: VolumeRow[]): BuiltFile {
  const groups = groupByVolume(chapters, volumes)
  const folder = safe(project.title || '未命名作品')
  const files: { name: string; data: Uint8Array }[] = []
  for (const g of groups) {
    const picked = pickChapters(g.chapters)
    if (!picked.length) continue
    const v = g.volume
    const name = v
      ? `第${String(v.index).padStart(2, '0')}卷${v.title ? '-' + safe(v.title) : ''}.txt`
      : '未分卷.txt'
    files.push({
      name: `${folder}/${name}`,
      data: enc.encode(v ? buildVolumeTxt(v, picked) : buildTxt(project.title || '未命名作品', picked)),
    })
  }
  if (!files.length) throw new Error('还没有正文可导出：先去 ⑦ 正文写一章')
  return { name: `${folder}-分卷-${stamp()}.zip`, bytes: zipStore(files), mime: 'application/zip' }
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
    case 'html':
      return { name: base + '.html', bytes: enc.encode(buildHtml(title, picked)), mime: 'text/html;charset=utf-8' }
    case 'epub': {
      const bytes = buildEpub(meta, picked)
      const bad = verifyEpub(bytes)
      if (bad) throw new Error('EPUB 自检没过：' + bad)
      return { name: base + '.epub', bytes, mime: 'application/epub+zip' }
    }
  }
}
