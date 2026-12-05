/**
 * 导出层命令行验证：不启浏览器，直接产出四种文件写到 .tmp-export/，
 * 再由 PowerShell 侧校验 ZIP 结构与 EPUB 规范。
 * 运行：npx esbuild scripts/verify-export.ts --bundle --platform=node --format=esm --outfile=.tmp-export/run.mjs && node .tmp-export/run.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { buildExport } from '../src/lib/export/build'
import type { ChapterRow, Project } from '../src/db/types'

const project = {
  id: 1,
  title: '我在规则怪谈里当物业',
  genreGroup: '都市',
  subGenres: ['都市异能'],
  tags: ['规则怪谈', '职场'],
  pitch: '物业值班员靠夜班表在规则怪谈里活下来',
  channel: '男频免费',
  targetWords: 1200000,
  chapterWords: 2000,
  dailyWords: 6000,
  stockWords: 0,
  startDate: '2026-12-01',
  createdAt: 0,
  updatedAt: 0,
} as unknown as Project

const rows: ChapterRow[] = [
  {
    id: 1,
    projectId: 1,
    index: 1,
    title: '报修单上的名字',
    goal: '',
    conflict: '',
    hookType: '危机',
    pleasureType: '揭秘',
    characterIds: [],
    wordTarget: 2000,
    content: '第一段正文，含 <尖括号> 与 & 符号，用来验证 XML 转义。\n\n第二段正文。',
    status: 'done',
    storyDay: 1,
    createdAt: 0,
    updatedAt: 0,
  },
  {
    id: 2,
    projectId: 1,
    index: 2,
    title: '空的这章不该出现在导出里',
    goal: '',
    conflict: '',
    hookType: '',
    pleasureType: '',
    characterIds: [],
    wordTarget: 2000,
    content: '   ',
    status: 'draft',
    storyDay: 2,
    createdAt: 0,
    updatedAt: 0,
  },
  {
    id: 3,
    projectId: 1,
    index: 6,
    title: '721 户没有人',
    goal: '',
    conflict: '',
    hookType: '悬念',
    pleasureType: '揭秘',
    characterIds: [],
    wordTarget: 2000,
    content: '第 6 章的正文。\n第二行。',
    status: 'done',
    storyDay: 3,
    createdAt: 0,
    updatedAt: 0,
  },
]

const out = '.tmp-export'
mkdirSync(out, { recursive: true })

for (const fmt of ['txt', 'md', 'docx', 'epub'] as const) {
  const file = buildExport(project, rows, fmt)
  writeFileSync(`${out}/${fmt}.bin`, file.bytes)
  const text = fmt === 'txt' || fmt === 'md' ? new TextDecoder().decode(file.bytes) : ''
  if (text) {
    console.log(`--- ${fmt} ---\n` + text.slice(0, 220).replace(/\n/g, '⏎') + '\n')
    if (text.includes('第 2 章')) throw new Error(`${fmt}: 空章被导出了`)
    if (!text.includes('第 6 章')) throw new Error(`${fmt}: 章号被重排了（第 6 章丢了）`)
  }
  console.log(`${fmt}: ${file.name} ${file.bytes.length} bytes`)
}
