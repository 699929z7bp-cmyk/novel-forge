import type {
  ConstraintRow,
  DirectionProfile,
  FactionRow,
  GoldenFingerRow,
  Project,
  TermRow,
  WorldDimRow,
} from '../db/types'

/**
 * 设定域给 AI 的上下文（B3-7）与约束关键词抽取（B3-6）。
 *
 * 两件事放在一个文件里，因为它们共用同一份「这本书现在长什么样」：
 *  - AI 出候选前，把已经写下的东西全给它，并明确说「不要和下面这些矛盾」；
 *  - 从金手指六问里抽约束时，用同样的实体词表去认「哪个词一出现就算越界」。
 *
 * 这里都是纯函数：不读库、不发请求。上下文怎么拼、冲突怎么判，单测里钉死；
 * 真正发请求的仍然是 AiCandidates，这一层只负责「给它什么」。
 */

export interface SettingWorld {
  project: Pick<Project, 'title' | 'genreGroup' | 'subGenres' | 'pitch' | 'channel'>
  direction?: DirectionProfile | null
  dims: Pick<WorldDimRow, 'dimension' | 'content'>[]
  gfs: Pick<GoldenFingerRow, 'name' | 'ability' | 'boundary' | 'cost'>[]
  factions: Pick<FactionRow, 'name' | 'ideology' | 'stance'>[]
  terms: Pick<TermRow, 'name' | 'type' | 'definition'>[]
  constraints: Pick<ConstraintRow, 'label' | 'abilityKeyword' | 'forbidKeyword'>[]
  /** 力量体系的一句话：等级名 + 与金手指的关系（7.4 起「关系」接下游，AI 也读） */
  power?: { tiers: string[]; relation?: string; jumpRule?: string } | null
}

const line = (label: string, value: string | null | undefined, empty = '（未填）') =>
  `${label}：${(value ?? '').trim() || empty}`

/** 只带前 N 条：上下文不是越长越好，模型看到 60 条名词反而抓不住重点 */
const topK = <T>(rows: T[], k: number) => rows.slice(0, k)

/**
 * 世界观候选的上下文。
 * 和旧版的差别：不止前 8 条世界观，还把势力、名词、约束、金手指一起给它，
 * 并显式列出「已经定下的规矩」，让模型知道哪些不能碰。
 */
export function worldContext(w: SettingWorld, dim: string): string {
  const parts = [
    line('书名', w.project.title),
    `题材：${w.project.genreGroup}${w.project.subGenres?.length ? ` / ${w.project.subGenres.join('、')}` : ''}`,
    line('频道', w.project.channel),
    line('卖点', w.project.pitch),
  ]
  if (w.direction) {
    const d = w.direction as unknown as Record<string, unknown>
    const bits: string[] = []
    for (const [k, label] of [
      ['tone', '基调'],
      ['pov', '视角'],
      ['audience', '目标读者'],
    ] as const) {
      const v = d[k]
      if (typeof v === 'string' && v.trim()) bits.push(`${label}：${v.trim()}`)
    }
    if (bits.length) parts.push(bits.join('；'))
  }
  parts.push(
    w.dims.length
      ? `已有世界观（逐条，别改写它们）：\n${topK(w.dims, 12)
          .map((d) => `- ${d.dimension}：${(d.content || '空').slice(0, 60)}`)
          .join('\n')}`
      : '已有世界观：无',
  )
  if (w.gfs.length) {
    parts.push(
      `金手指（不能给它们加新限制，也不能让新设定绕过它们）：\n${topK(w.gfs, 4)
        .map((g) => `- ${g.name || '未命名'}：能力 ${g.ability || '未填'}；边界 ${g.boundary || '未填'}；代价 ${g.cost || '未填'}`)
        .join('\n')}`,
    )
  }
  if (w.factions.length) {
    parts.push(`已有势力：${topK(w.factions, 8).map((f) => `${f.name}（${f.ideology || f.stance || '无描述'}）`).join('；')}`)
  }
  if (w.terms.length) {
    parts.push(`已有名词：${topK(w.terms, 10).map((t) => `${t.name}${t.type ? `·${t.type}` : ''}`).join('、')}`)
  }
  const live = w.constraints.filter((c) => c.abilityKeyword && c.forbidKeyword)
  if (live.length) {
    parts.push(`已生效的硬约束（新内容必须遵守）：${live.map((c) => c.label || `${c.abilityKeyword}×${c.forbidKeyword}`).join('；')}`)
  }
  if (w.power?.tiers.length) {
    parts.push(`力量体系（从低到高）：${topK(w.power.tiers, 10).join(' → ')}`)
  }
  if (w.power?.relation?.trim()) {
    parts.push(`体系与金手指的关系：${w.power.relation.trim()}`)
  }
  parts.push(`本次只写「${dim}」这一个维度，给 3 条，每条一句话，必须能和上面任何一条共存。`)
  return parts.join('\n')
}

/** 金手指「代价」候选的上下文：把这本书的资源和规则都摆出来，代价才长得像这本书里的代价 */
export function goldenCostContext(w: SettingWorld, gf: Pick<GoldenFingerRow, 'name' | 'ability' | 'boundary' | 'cost'>): string {
  return [
    line('书名', w.project.title),
    line('卖点', w.project.pitch),
    `金手指：${gf.name || '（未命名）'}`,
    `能力：${gf.ability || '（未填）'}`,
    `边界：${gf.boundary || '（未填）'}`,
    `现有代价：${gf.cost || '（空）'}`,
    w.factions.length ? `这个世界里能收代价的东西：${topK(w.factions, 6).map((f) => f.name).join('、')}` : '',
    w.terms.length ? `已有设定：${topK(w.terms, 8).map((t) => t.name).join('、')}` : '',
    w.power?.relation?.trim() ? `体系与金手指的关系（代价必须落在这层关系里）：${w.power.relation.trim()}` : '',
    w.power?.jumpRule?.trim() ? `越级规则：${w.power.jumpRule.trim()}` : '',
    '代价要落在这个世界已有的东西上（钱、身份、关系、时间），不要凭空造一套新的货币或组织。',
  ]
    .filter(Boolean)
    .join('\n')
}

/* ---------------- 冲突预检（B3-7） ---------------- */

export interface ConflictHint {
  /** 和哪一条撞了 */
  with: string
  why: string
}

const CN_NUM = /[零一二两三四五六七八九十百千万]+/g

/**
 * 候选文本落库前的冲突预检。
 * 不是「语义矛盾检测」——那需要模型；这里只抓三类能算出来的硬冲突：
 *  1. 用了已存在的名字，却给了不同的解释；
 *  2. 数字和已登记的数值对不上（同一名词两个数）；
 *  3. 触碰了已生效约束里的禁区词。
 */
export function conflictHints(candidate: string, w: SettingWorld, numeric: { name: string; value: number }[] = []): ConflictHint[] {
  const text = (candidate ?? '').trim()
  if (!text) return []
  const out: ConflictHint[] = []

  for (const t of w.terms) {
    if (!t.name || !text.includes(t.name)) continue
    if (t.definition && !text.includes(t.definition.slice(0, 6))) {
      out.push({ with: `名词「${t.name}」`, why: `这一条已经有定义：${t.definition.slice(0, 24)}…；候选里又写了一遍，可能对不上` })
    }
  }
  for (const c of w.constraints) {
    if (!c.abilityKeyword || !c.forbidKeyword) continue
    const forbid = c.forbidKeyword.split(/[|｜、，,\s]+/).filter(Boolean)
    if (forbid.some((f) => text.includes(f))) {
      out.push({ with: `约束「${c.label || c.abilityKeyword}」`, why: `候选里出现了禁区词「${forbid.filter((f) => text.includes(f)).join('、')}」` })
    }
  }
  for (const n of numeric) {
    if (!n.name || !text.includes(n.name)) continue
    const nums = text.match(CN_NUM) ?? []
    if (!nums.length) continue
    out.push({ with: `数值「${n.name}」`, why: `登记值是 ${n.value}；候选里另写了 ${nums.join('、')}，落库前对一下` })
  }
  return out
}

/* ---------------- 约束关键词抽取（B3-6） ---------------- */

export interface ConstraintDraft {
  label: string
  abilityKeyword: string
  forbidKeyword: string
}

const TIME_WORDS = ['白天', '夜晚', '夜里', '正午', '午夜', '凌晨', '黄昏', '雨天', '阴天', '月圆', '满月', '水下', '高空']
const SPLIT = /[；;。\n]/

/**
 * 从金手指六问里抽约束候选。
 *
 * 旧实现把句子直接建成条目、关键词全空——那种条目永远不会参与校验，
 * 只是把「约束词典」填成一堆死行。这里反过来：
 * **抽不出禁区词就不返回**，宁可少一条，也不制造一条假约束。
 *
 * 禁区词怎么认：句子里出现已知实体名（名词 / 势力）或时间词，就算「一出现就危险」。
 * 能力词固定用金手指名——正文里写到这个名字，基本就是在用它。
 */
export function planConstraintDrafts(
  gfs: Pick<GoldenFingerRow, 'name' | 'boundary' | 'failCondition'>[],
  known: { terms?: string[]; factions?: string[] } = {},
): ConstraintDraft[] {
  const words = [...(known.terms ?? []), ...(known.factions ?? []), ...TIME_WORDS]
    .map((s) => s.trim())
    .filter((s) => s.length >= 2 && s.length <= 8)
  const out: ConstraintDraft[] = []
  const seen = new Set<string>()
  for (const g of gfs) {
    const clauses = `${g.boundary}；${g.failCondition}`.split(SPLIT).map((s) => s.trim()).filter(Boolean)
    for (const clause of clauses) {
      if (seen.has(clause)) continue
      const forbid = words.filter((w) => clause.includes(w))
      const ability = (g.name ?? '').trim()
      if (!forbid.length || !ability) continue
      seen.add(clause)
      out.push({
        label: clause,
        abilityKeyword: ability,
        forbidKeyword: [...new Set(forbid)].slice(0, 3).join('|'),
      })
    }
  }
  return out
}
