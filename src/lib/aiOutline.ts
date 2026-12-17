/**
 * AI 辅助：大纲 / 分卷卷纲（纯函数 + 调模型封装，不直接写库）。
 *
 * 边界与 lib/ai.ts 一致：
 *  1. 只出「草稿 / 评审」，模型输出不直接落库；采纳是人点的动作，页面拿到 patch 再写；
 *  2. 合并默认只补空白，手写非空字段一律不动（overwrite 才替换）；
 *  3. 不编章区间、不新建卷：分卷数量由「按目标字数建卷」按钮定，AI 只往已有卷里补四件事。
 *
 * 上下文怎么拼、草稿怎么解析、空白怎么补，都在这一层钉死，可单测；真正发请求的仍走 aiChat。
 */

import type { DirectionProfile, Project, VolumeRow } from '../db/types'
import { aiChat, AiError, type AiConfig, type AiMessage } from './ai'
import { directionBrief } from './directionBrief'
import { chapterRange, volumeSortKey } from './volumes'

/** 一卷的 AI 草稿（四件事 + 卷名） */
export interface AiVolumeDraft {
  index: number
  title: string
  goal: string
  conflict: string
  climax: string
  hook: string
}

/** 一条 AI 评审：哪个卷、什么问题、怎么改 */
export interface AiOutlineReview {
  volume: string
  issue: string
  suggestion: string
}

const FIELD_LABELS: Record<keyof Omit<AiVolumeDraft, 'index'>, string> = {
  title: '卷名',
  goal: '卷目标',
  conflict: '卷内冲突',
  climax: '卷末高潮',
  hook: '卷末钩子',
}

/** 上下文里每条卷的一行；空字段标「未填」，避免模型自己补 */
function volumeLine(v: VolumeRow): string {
  const r = chapterRange(v)
  const range = r ? `第 ${r.from}–${r.to} 章` : '未标章范围'
  const cells: [string, string][] = [
    ['目标', v.goal],
    ['冲突', v.conflict],
    ['高潮', v.climax],
    ['钩子', v.hook],
  ]
  const body = cells.map(([k, x]) => `${k}：${(x ?? '').trim() || '未填'}`).join('；')
  return `- 第 ${v.index} 卷${v.title ? `《${v.title}》` : ''}（${range}）｜${body}`
}

/** 把这本书现在长什么样整理成提示词上下文；上下文含已有卷四件事与方向六维。 */
export function outlineContext(project: Project, dir: DirectionProfile | undefined, volumes: VolumeRow[]): string {
  const brief = directionBrief(dir)
  const parts: string[] = [
    `书名：${project.title || '未命名'}`,
    `题材：${project.genreGroup}${project.subGenres?.length ? ` / ${project.subGenres.join('、')}` : ''}`,
    `标签：${project.tags?.join('、') || '未填'}`,
    `频道：${project.channel || '未填'}`,
    `卖点：${project.pitch || '未填'}`,
    `篇幅：目标 ${project.targetWords || 0} 字 · 单章 ${project.chapterWords || 0} 字`,
  ]
  if (brief.aiLines.length) parts.push(`写作方向：${brief.aiLines.join('；')}`)
  const sorted = [...volumes].sort((a, b) => volumeSortKey(a) - volumeSortKey(b))
  parts.push(sorted.length ? `已有卷纲（逐条保留，不要改写手写内容）：\n${sorted.map(volumeLine).join('\n')}` : '已有卷纲：无')
  return parts.join('\n')
}

const DRAFT_SYSTEM = [
  '你是中文网络小说的分卷编辑。你只给已有卷补写空着的四件事，不写正文、不写章节、不编人物小传、不编章区间。',
  '每卷四件事：卷目标（这一卷要解决什么）、卷内主要冲突（主角卡在哪）、卷末高潮（靠什么事件把压力推到顶）、卷末钩子（引向下一卷的悬念）。',
  '已有卷里手写过的内容必须保留，不要润色、不要改写；只补缺的那一格。',
  '每条一句话、具体到能落地，禁止「新颖」「独特」「有张力」这类空话。',
  '只输出一个 JSON 数组，不要 Markdown、不要代码块、不要前后解释。',
  'JSON 形状：[{"index":1,"title":"","goal":"","conflict":"","climax":"","hook":""}]',
  '全部用简体中文。',
].join('\n')

const REVIEW_SYSTEM = [
  '你是小说大纲评审。对照这本书的主线爽点、钩子偏好和结构，检查已有卷纲：有没有偏离主线、卷末高潮缺位、卷末钩子断档、四件事互相打架。',
  '只挑问题，不夸优点；没有明显问题就返回空数组。',
  '每条给出所属卷、问题类型、一句可执行的修改建议；建议要落在这一卷的目标 / 冲突 / 高潮 / 钩子上。',
  '只输出一个 JSON 数组，不要 Markdown、不要代码块、不要前后解释。',
  'JSON 形状：[{"volume":"","issue":"","suggestion":""}]',
  '全部用简体中文。',
].join('\n')

export function outlineDraftMessages(project: Project, dir: DirectionProfile | undefined, volumes: VolumeRow[]): AiMessage[] {
  return [
    { role: 'system', content: DRAFT_SYSTEM },
    {
      role: 'user',
      content: `${outlineContext(project, dir, volumes)}\n\n请为已有卷补空白四件事，按上面的 JSON 形状输出。`,
    },
  ]
}

export function outlineReviewMessages(project: Project, dir: DirectionProfile | undefined, volumes: VolumeRow[]): AiMessage[] {
  return [
    { role: 'system', content: REVIEW_SYSTEM },
    {
      role: 'user',
      content: `${outlineContext(project, dir, volumes)}\n\n请评审已有卷纲，按上面的 JSON 形状输出问题条目。`,
    },
  ]
}

function record(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function extractArray(raw: string): unknown[] {
  let s = raw.trim()
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()
  const start = s.indexOf('[')
  const end = s.lastIndexOf(']')
  if (start < 0 || end <= start) throw new AiError('AI 没有返回 JSON 数组，重试一次或换个模型')
  try {
    const parsed = JSON.parse(s.slice(start, end + 1))
    return Array.isArray(parsed) ? parsed : []
  } catch {
    throw new AiError('AI 返回的 JSON 解析失败，重试一次或换个模型')
  }
}

const cleanText = (v: unknown, max = 120): string => {
  if (typeof v !== 'string') return ''
  return v.trim().replace(/^["“「']|["”」']$/g, '').trim().slice(0, max)
}

/** 解析分卷草稿；非法条目跳过，整张不因为一条脏数据报废。 */
export function parseOutlineDraft(raw: string): AiVolumeDraft[] {
  return extractArray(raw)
    .filter(record)
    .map((o) => {
      const index = Number(o.index)
      const draft: AiVolumeDraft = {
        index: Number.isFinite(index) && index > 0 ? Math.floor(index) : 0,
        title: cleanText(o.title, 40),
        goal: cleanText(o.goal),
        conflict: cleanText(o.conflict),
        climax: cleanText(o.climax),
        hook: cleanText(o.hook),
      }
      return draft
    })
    .filter((d) => d.index > 0 && (d.goal || d.conflict || d.climax || d.hook || d.title))
}

/** 解析评审条目；缺字段的条目跳过。 */
export function parseOutlineReview(raw: string): AiOutlineReview[] {
  return extractArray(raw)
    .filter(record)
    .map((o) => ({
      volume: cleanText(o.volume, 40),
      issue: cleanText(o.issue, 80),
      suggestion: cleanText(o.suggestion, 120),
    }))
    .filter((r) => r.issue || r.suggestion)
}

/** 单条草稿并入现有卷：默认只补空白，手写非空不动；返回要写库的 patch 与补了几格。 */
export function mergeVolumeDraft(
  volume: VolumeRow,
  draft: AiVolumeDraft,
  overwrite = false,
): { patch: Partial<VolumeRow>; filled: number } {
  const patch: Partial<VolumeRow> = {}
  let filled = 0
  const keys: Array<keyof typeof FIELD_LABELS> = ['title', 'goal', 'conflict', 'climax', 'hook']
  for (const k of keys) {
    const next = draft[k]
    if (!next) continue
    const had = (volume[k] ?? '').trim().length > 0
    if (had && !overwrite) continue
    if (had && overwrite) filled += 1
    else filled += 1
    ;(patch[k] as string) = next
  }
  return { patch, filled }
}

/** 把草稿对齐到已有卷（按卷号 index）；对不上号的草稿忽略，不新建卷。 */
export function matchDrafts(
  volumes: VolumeRow[],
  drafts: AiVolumeDraft[],
): Array<{ volume: VolumeRow; draft: AiVolumeDraft; filled: number; patch: Partial<VolumeRow> }> {
  const byIndex = new Map(volumes.map((v) => [v.index, v]))
  const out: Array<{ volume: VolumeRow; draft: AiVolumeDraft; filled: number; patch: Partial<VolumeRow> }> = []
  for (const draft of drafts) {
    const volume = byIndex.get(draft.index)
    if (!volume) continue
    const { patch, filled } = mergeVolumeDraft(volume, draft)
    out.push({ volume, draft, filled, patch })
  }
  return out
}

/** 调模型补卷纲草稿；调用方只拿数据，不在这里写库。 */
export async function generateOutlineDraft(
  cfg: AiConfig,
  project: Project,
  dir: DirectionProfile | undefined,
  volumes: VolumeRow[],
): Promise<AiVolumeDraft[]> {
  const raw = await aiChat(cfg, outlineDraftMessages(project, dir, volumes), { maxTokens: 1400, timeoutMs: 90000 })
  return parseOutlineDraft(raw)
}

/** 调模型评审现有卷纲；返回问题条目，不写库。 */
export async function generateOutlineReview(
  cfg: AiConfig,
  project: Project,
  dir: DirectionProfile | undefined,
  volumes: VolumeRow[],
): Promise<AiOutlineReview[]> {
  const raw = await aiChat(cfg, outlineReviewMessages(project, dir, volumes), { maxTokens: 1000, timeoutMs: 90000 })
  return parseOutlineReview(raw)
}

export { FIELD_LABELS }
