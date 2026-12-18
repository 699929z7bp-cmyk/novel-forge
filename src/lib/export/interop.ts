import type { ChapterRow, ForeshadowRow, Project, VolumeRow } from '../../db/types'
import { foreshadowState, stateLabel } from '../foreshadow'
import { volumeSortKey } from '../volumes'
import { pickChapters } from './build'
import type { BuiltFile } from './types'
import { zipStore } from './zip'

const enc = new TextEncoder()

/** 文件名安全化：和 build.ts 同一套规则，两处别各写一份 */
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

/** YAML 里双引号字符串要转义反斜杠和引号，否则书名带引号会把 front matter 截断 */
const yaml = (s: string): string => '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'

const words = (s: string): number => s.replace(/\s/g, '').length

/** 章节正文按空行分段：Markdown 里必须留空行，否则 Obsidian 会把整章并成一段 */
const paragraphs = (text: string): string =>
  text
    .replace(/\r\n/g, '\n')
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n\n')

/** front matter 里的长文本压成单行：换行留在 YAML 字符串里会把 front matter 截断 */
const flatLine = (s: string): string => s.replace(/\s+/g, ' ').trim()

const baseName = (c: ChapterRow): string =>
  `${String(c.index).padStart(3, '0')}${c.title ? ' ' + safe(c.title) : ''}`

/**
 * Obsidian 分章包：一章一个 .md，带 YAML front matter，外加一份索引。
 *
 * 为什么不是「整本一个 .md」：Obsidian 的搜索、大纲、双链都按单文件工作；
 * 整本塞一个文件，等于把一本书变成一个几万字的笔记，谁也定位不到第 80 章。
 */
export function buildObsidianZip(project: Project, chapters: ChapterRow[]): BuiltFile {
  const picked = pickChapters(chapters)
  if (!picked.length) throw new Error('还没有正文可导出：先去 ⑦ 正文写一章')
  const title = project.title || '未命名作品'
  const folder = safe(title)
  const rows = [...chapters]
    .filter((c) => (c.content ?? '').trim().length > 0)
    .sort((a, b) => a.index - b.index)
  const tags = ['小说', ...(project.tags ?? []).filter(Boolean)]
  const total = rows.reduce((n, c) => n + words(c.content), 0)

  const files: { name: string; data: Uint8Array }[] = []

  const index: string[] = [
    '---',
    `title: ${yaml(title)}`,
    'kind: 小说索引',
    '---',
    '',
    `# ${title}`,
    '',
    [
      project.genreGroup && `题材：${[project.genreGroup, ...(project.subGenres ?? [])].filter(Boolean).join(' / ')}`,
      project.channel && `频道：${project.channel}`,
      `进度：${rows.length} 章 · ${total.toLocaleString('zh-CN')} 字`,
    ]
      .filter(Boolean)
      .join('　·　'),
    '',
  ]
  if (project.pitch?.trim()) index.push('> ' + project.pitch.trim().replace(/\n+/g, ' '), '')
  index.push('## 章节', '')
  for (const c of rows) index.push(`- [[${baseName(c)}]]`)

  files.push({ name: `${folder}/${folder}.md`, data: enc.encode(index.join('\n')) })

  for (const c of rows) {
    const people = Array.isArray(c.characterIds) ? c.characterIds : []
    const head = [
      '---',
      `title: ${yaml('第 ' + c.index + ' 章' + (c.title ? '　' + c.title : ''))}`,
      `book: ${yaml(title)}`,
      `chapter: ${c.index}`,
      `status: ${c.status}`,
      // 细纲字段随章带出，外部工具按钩子 / 爽点 / 人物检索时不至于只剩正文
      `goal: ${yaml(flatLine(c.goal))}`,
      `conflict: ${yaml(flatLine(c.conflict))}`,
      `hook: ${yaml(c.hookType || '')}`,
      `pleasure: ${yaml(c.pleasureType || '')}`,
      `characters: [${people.join(', ')}]`,
      `sideLine: ${yaml(c.sideLine || '')}`,
      `viewpoint: ${yaml(c.viewpoint || '')}`,
      `wordTarget: ${c.wordTarget ?? 0}`,
      `storyDay: ${c.storyDay ?? 'null'}`,
      'tags:',
      ...[...tags, ...(c.tags ?? [])].map((t) => '  - ' + t),
      '---',
      '',
      `# 第 ${c.index} 章${c.title ? '　' + c.title : ''}`,
      '',
      paragraphs(c.content),
      '',
    ]
    files.push({ name: `${folder}/${baseName(c)}.md`, data: enc.encode(head.join('\n')) })
  }

  return { name: `${folder}-obsidian-${stamp()}.zip`, bytes: zipStore(files), mime: 'application/zip' }
}

/**
 * 单本 JSON：给「别的工具」读的结构化导出。
 *
 * 和整库备份的区别：备份给自己恢复用（含本地自增 id、outbox 状态）；
 * 这份给外面用（不含本地 id，章节按 index 排序，字段名稳定）。
 * 没有正文也能导：选题阶段就该能把结构交给排期表或外部看板。
 */
export function buildProjectJson(
  project: Project,
  chapters: ChapterRow[],
  volumes: VolumeRow[],
  foreshadows: ForeshadowRow[] = [],
): BuiltFile {
  const rows = [...chapters].sort((a, b) => a.index - b.index)
  const total = rows.reduce((n, c) => n + words(c.content ?? ''), 0)
  // 逾期基准与伏笔簿 / 总览一致：只认写了正文的章，细纲排到哪儿不算数
  const writtenMax = rows.reduce((m, c) => (words(c.content ?? '') > 0 ? Math.max(m, c.index) : m), 0)
  const data = {
    app: '墨稿',
    schema: 1,
    exportedAt: new Date().toISOString(),
    project: {
      title: project.title || '',
      genreGroup: project.genreGroup || '',
      subGenres: project.subGenres ?? [],
      tags: project.tags ?? [],
      topicLine: project.topicLine ?? '',
      pitch: project.pitch ?? '',
      pitchChecks: project.pitchChecks ?? [],
      planViews: project.planViews ?? [],
      channel: project.channel || '',
      targetWords: project.targetWords ?? 0,
      chapterWords: project.chapterWords ?? 0,
      dailyWords: project.dailyWords ?? 0,
      stockWords: project.stockWords ?? 0,
      startDate: project.startDate || '',
    },
    volumes: [...volumes]
      .sort((a, b) => volumeSortKey(a) - volumeSortKey(b))
      .map((v) => ({
        index: v.index,
        order: typeof v.order === 'number' ? v.order : v.index,
        title: v.title || '',
        goal: v.goal || '',
        conflict: v.conflict || '',
        climax: v.climax || '',
        hook: v.hook || '',
        fromChapter: v.fromChapter ?? null,
        toChapter: v.toChapter ?? null,
        characterIds: Array.isArray(v.characterIds) ? [...v.characterIds] : [],
        sideLines: v.sideLines ?? '',
        status: v.status || '规划中',
        tags: Array.isArray(v.tags) ? [...v.tags] : [],
        note: v.note ?? '',
        storyDayFrom: v.storyDayFrom ?? null,
        storyDayTo: v.storyDayTo ?? null,
      })),
    chapters: rows.map((c) => ({
      index: c.index,
      title: c.title || '',
      status: c.status,
      // 细纲字段必须随结构一起带出：交接 JSON / 再导入往返一趟，目标 / 冲突 / 钩子 / 爽点 / 人物 / 目标字数不能丢
      goal: c.goal || '',
      conflict: c.conflict || '',
      hookType: c.hookType || '',
      pleasureType: c.pleasureType || '',
      characterIds: Array.isArray(c.characterIds) ? [...c.characterIds] : [],
      tags: Array.isArray(c.tags) ? [...c.tags] : [],
      sideLine: c.sideLine ?? '',
      viewpoint: c.viewpoint ?? '',
      wordTarget: c.wordTarget ?? 0,
      words: words(c.content ?? ''),
      storyDay: c.storyDay ?? null,
      writtenAt: c.writtenAt ?? null,
      content: c.content ?? '',
    })),
    // 伏笔簿是唯一记录「未兑现承诺」的账本：交接 JSON 必须带出，字段与页面一一对应
    foreshadows: [...foreshadows]
      .sort((a, b) => (a.planChapter ?? 99999) - (b.planChapter ?? 99999))
      .map((f) => ({
        content: f.content ?? '',
        plantChapter: f.plantChapter ?? null,
        planChapter: f.planChapter ?? null,
        resolvedChapter: f.resolvedChapter ?? null,
        state: stateLabel(foreshadowState(f, writtenMax)),
        note: f.note ?? '',
      })),
    stats: { chapters: rows.length, words: total, foreshadows: foreshadows.length },
  }
  const name = `${safe(project.title || '未命名作品')}-${stamp()}.json`
  return { name, bytes: enc.encode(JSON.stringify(data, null, 2)), mime: 'application/json;charset=utf-8' }
}