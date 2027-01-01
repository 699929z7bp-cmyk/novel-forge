/**
 * AI 起草「创作方向」：只生成一张草稿，不直接写库。
 *
 * 边界：
 * 1. 模型只能从 options.ts 的真实选项里选，不能自造视角 / 结构 / 爽点 / 钩子；
 * 2. 输出是结构化草稿，页面先展示，用户点「套用」才进 draft；
 * 3. 不写正文、不编情节、不编不存在的对标书名。
 */

import type { DirectionProfile, Project } from '../db/types'
import { aiChat, AiError, type AiConfig, type AiMessage } from './ai'
import { HOOK_TYPES, PLEASURE_TYPES, POVS, STRUCTURES, STYLES, TONES } from './options'
import { applyDirectionTemplate, type DirectionTemplate } from './directionTemplates'

export interface AiDirectionPlan {
  pov: string
  structure: string
  tone: string
  style: string
  mainPleasure: string
  mainHook: string
  likeWhat: string
  different: string
  discipline: string[]
  /** 为什么这样配；只作说明，不参与打分 */
  reason?: string
}

type OptionKey = 'pov' | 'structure' | 'tone' | 'style' | 'mainPleasure' | 'mainHook'

const OPTIONS: Record<OptionKey, readonly string[]> = {
  pov: POVS.map((x) => x.value),
  structure: STRUCTURES.map((x) => x.value),
  tone: TONES.map((x) => x.value),
  style: STYLES.map((x) => x.value),
  mainPleasure: PLEASURE_TYPES,
  mainHook: HOOK_TYPES,
}

const LABELS: Record<OptionKey, string> = {
  pov: '叙事视角',
  structure: '结构',
  tone: '情绪基调',
  style: '文风',
  mainPleasure: '主线爽点',
  mainHook: '钩子偏好',
}

const SYSTEM = [
  '你是中文网络小说的方向编辑。你只输出一张「创作方向草稿」，不写正文、不写章节、不写人物小传、不编具体情节。',
  '硬性要求：六维只能从下面给出的选项里选，必须原样照抄，不能改字、不能加括号、不能自造近义词。',
  '如果已有方向，优先沿用已有选择；只有空缺或明显冲突时才换。',
  `叙事视角：${OPTIONS.pov.join(' / ')}`,
  `结构：${OPTIONS.structure.join(' / ')}`,
  `情绪基调：${OPTIONS.tone.join(' / ')}`,
  `文风：${OPTIONS.style.join(' / ')}`,
  `主线爽点：${OPTIONS.mainPleasure.join(' / ')}`,
  `钩子偏好：${OPTIONS.mainHook.join(' / ')}`,
  'likeWhat：15–60 字，写成「像《书名》这种……」。没有具体对标就用类型说法，不要编造不存在的书名。',
  'different：15–60 字，必须是一个具体变量（代价、视角、爽点来源、关系等），不要形容词堆砌。',
  'discipline：正好 3 条「不写……」，分别覆盖节奏、人物、爽点；每条 8–40 字，必须是可检查的行为禁令。',
  'reason：60 字以内，说明这套方向为什么和书名 / 题材 / 频道对得上。',
  '只输出一个 JSON 对象，不要 Markdown、不要代码块、不要前后解释。',
  'JSON 形状：{"pov":"","structure":"","tone":"","style":"","mainPleasure":"","mainHook":"","likeWhat":"","different":"","discipline":["","",""],"reason":""}',
  '全部用简体中文。',
].join('\n')

/** 把已有信息整理成提示词上下文；空字段明确写「未定」，避免模型自己补。 */
export function directionContext(project: Project, dir: DirectionProfile): string {
  const existing = [
    `视角：${dir.pov || '未定'}`,
    `结构：${dir.structure || '未定'}`,
    `基调：${dir.tone || '未定'}`,
    `文风：${dir.style || '未定'}`,
    `爽点：${dir.mainPleasure || '未定'}`,
    `钩子：${dir.mainHook || '未定'}`,
    `像什么：${dir.likeWhat || '未填'}`,
    `哪里不一样：${dir.different || '未填'}`,
    `一句话定位：${dir.oneLine || '未填'}`,
  ]
  return [
    `书名：${project.title}`,
    `题材：${project.genreGroup} / ${project.subGenres.join('、') || '未填'}`,
    `标签：${project.tags.join('、') || '未填'}`,
    `频道：${project.channel}`,
    `卖点：${project.pitch || '未填'}`,
    `篇幅：目标 ${project.targetWords || 0} 字 · 单章 ${project.chapterWords || 0} 字`,
    project.topicLine ? `一句话题材：${project.topicLine}` : '',
    '',
    '已有方向：',
    ...existing,
  ]
    .filter((x) => x !== '')
    .join('\n')
}

export function directionMessages(project: Project, dir: DirectionProfile): AiMessage[] {
  return [
    { role: 'system', content: SYSTEM },
    {
      role: 'user',
      content: `${directionContext(project, dir)}\n\n请按上面的选项表给一张方向草稿，只输出 JSON。`,
    },
  ]
}

function record(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function cleanText(v: unknown, label: string, min: number, max: number): string {
  if (typeof v !== 'string') throw new AiError(`AI 草稿里的「${label}」不是文字`)
  const s = v.trim().replace(/^["“「']|["”」']$/g, '').trim()
  if (s.length < min) throw new AiError(`AI 草稿里的「${label}」太短，至少要 ${min} 个字`)
  if (s.length > max) throw new AiError(`AI 草稿里的「${label}」太长，最多 ${max} 个字`)
  return s
}

function optionOf(v: unknown, key: OptionKey): string {
  const label = LABELS[key]
  if (typeof v !== 'string') throw new AiError(`AI 草稿没有给出「${label}」`)
  const normalized = v
    .trim()
    .replace(/^["“「']|["”」']$/g, '')
    .replace(/[。；;，,]$/g, '')
    .trim()
  const hit = OPTIONS[key].find((x) => x === normalized)
  if (!hit) {
    throw new AiError(`AI 给的「${label}」不在选项表里：${v}。允许：${OPTIONS[key].join(' / ')}`)
  }
  return hit
}

function extractJson(raw: string): unknown {
  let s = raw.trim()
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()
  const start = s.indexOf('{')
  const end = s.lastIndexOf('}')
  if (start < 0 || end <= start) throw new AiError('AI 没有返回 JSON 草稿，重试一次或换个模型')
  try {
    return JSON.parse(s.slice(start, end + 1))
  } catch {
    throw new AiError('AI 返回的 JSON 解析失败，重试一次或换个模型')
  }
}

/** 解析并校验模型输出；任何一项不合法都整张草稿退回，避免半张错方向写进页面。 */
export function parseDirectionPlan(raw: string): AiDirectionPlan {
  const obj = extractJson(raw)
  if (!record(obj)) throw new AiError('AI 草稿不是一个 JSON 对象')

  const disciplineRaw = obj.discipline
  if (!Array.isArray(disciplineRaw)) throw new AiError('AI 草稿缺少「写作纪律」')
  const seen = new Set<string>()
  const discipline: string[] = []
  for (const item of disciplineRaw) {
    if (typeof item !== 'string') continue
    const s = item.trim().replace(/^["“「']|["”」']$/g, '').trim()
    if (s.length < 8) continue
    if (s.length > 60) throw new AiError('AI 给的写作纪律太长，单条最多 60 个字')
    if (seen.has(s)) continue
    seen.add(s)
    discipline.push(s)
  }
  if (discipline.length < 3) throw new AiError('AI 给的写作纪律不足 3 条，重试一次')

  const reason = typeof obj.reason === 'string' ? obj.reason.trim().slice(0, 200) : ''

  return {
    pov: optionOf(obj.pov, 'pov'),
    structure: optionOf(obj.structure, 'structure'),
    tone: optionOf(obj.tone, 'tone'),
    style: optionOf(obj.style, 'style'),
    mainPleasure: optionOf(obj.mainPleasure, 'mainPleasure'),
    mainHook: optionOf(obj.mainHook, 'mainHook'),
    likeWhat: cleanText(obj.likeWhat, '像什么', 6, 120).replace(/^像\s+《/, '像《'),
    different: cleanText(obj.different, '哪里不一样', 6, 120),
    discipline: discipline.slice(0, 3),
    reason,
  }
}

/** 调模型拿草稿。调用方只拿数据，不在这里写库。 */
export async function generateDirectionPlan(
  cfg: AiConfig,
  project: Project,
  dir: DirectionProfile,
): Promise<AiDirectionPlan> {
  const raw = await aiChat(cfg, directionMessages(project, dir), { maxTokens: 1200, timeoutMs: 90000 })
  return parseDirectionPlan(raw)
}

/** 把草稿转成模板形状，复用「只补空白 / 覆盖已填」的既有逻辑。 */
export function planAsTemplate(plan: AiDirectionPlan): DirectionTemplate {
  return {
    id: 'ai-draft',
    name: 'AI 草稿',
    tag: 'AI',
    groups: [],
    pitch: plan.reason ?? '',
    values: {
      pov: plan.pov,
      structure: plan.structure,
      tone: plan.tone,
      style: plan.style,
      mainPleasure: plan.mainPleasure,
      mainHook: plan.mainHook,
      likeWhat: plan.likeWhat,
      different: plan.different,
    },
    discipline: plan.discipline,
  }
}

/** 返回只含要改字段的 patch，以及实际填了几项。 */
export function applyAiDirection(
  dir: DirectionProfile,
  plan: AiDirectionPlan,
  overwrite = false,
): { patch: Partial<DirectionProfile>; filled: number } {
  return applyDirectionTemplate(dir, planAsTemplate(plan), overwrite)
}
