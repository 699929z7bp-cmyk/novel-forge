import type { ChapterRow, CharacterRow, ConstraintRow, NumericFactRow } from '../db/types'
import { hasNumericValue } from './numericValue'
import { runPillarChecks } from './pillarRules'

export type IssueType = 'pillar' | 'setting' | 'alias' | 'timeline' | 'numeric' | 'tier'

export interface Issue {
  /** 稳定 key：用于「忽略」，同一问题不会反复冒出来 */
  key: string
  type: IssueType
  level: 'red' | 'yellow'
  title: string
  detail: string
  chapterIndex: number
  chapterId: number
  snippet: string
  /** 命中词，用于高亮 */
  hits: string[]
}

export interface CheckConfig {
  /** 同一章出现几种称呼算混用 */
  aliasForms: number
}

export const DEFAULT_CHECKS: CheckConfig = { aliasForms: 3 }

/**
 * 校验类型单一真源：标签、说明、是否上统计卡。
 * 新增一个校验类型时，标签/描述/统计卡在这里一处登记即可（检测分支仍在 runChecks 内）。
 */
export const ISSUE_TYPES = [
  { key: 'pillar', label: '定调', card: true, desc: '方向页五支柱定下的口径，正文没兑现：人称口径、情绪内核、主题母题、黄金三章卖点。判不了的规则不跑，只报词表能确认的' },
  { key: 'setting', label: '设定', card: true, desc: '金手指约束：同一段里既出现了能力词，又出现了禁区条件 → 疑似越界，交人确认' },
  { key: 'alias', label: '称谓', card: true, desc: '同一章里同一个人用了多种称呼 → 读者容易认错人' },
  { key: 'timeline', label: '时间线', card: true, desc: '故事天数倒序 → 昨天刚入门，今天说入门三年' },
  { key: 'numeric', label: '数值', card: true, desc: '正文数字与设定表登记值不一致 → 十万大军下一章变一万' },
  { key: 'tier', label: '境界', card: false, desc: '同一章里出现的境界跨度太大 → 越级是爽点，但没写清过程就是崩盘点' },
] as const satisfies ReadonlyArray<{ key: IssueType; label: string; desc: string; card: boolean }>

export const TYPE_LABEL: Record<IssueType, string> = Object.fromEntries(
  ISSUE_TYPES.map((t) => [t.key, t.label]),
) as Record<IssueType, string>

export const TYPE_DESC: Record<IssueType, string> = Object.fromEntries(
  ISSUE_TYPES.map((t) => [t.key, t.desc]),
) as Record<IssueType, string>

/* ---------------- 工具 ---------------- */

const splitParagraphs = (text: string | null | undefined) =>
  (text ?? '')
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean)

const alternatives = (kw: string) =>
  kw
    .split(/[|｜、，,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)

function hitKeyword(text: string, kw: string): string | null {
  for (const a of alternatives(kw)) {
    if (a && text.includes(a)) return a
  }
  return null
}

const CN_DIGITS: Record<string, number> = {
  零: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
}
const CN_UNITS: Record<string, number> = { 十: 10, 百: 100, 千: 1000, 万: 10000 }

/** 中文数字转数值，只覆盖小说里常见写法（七 / 十二 / 一百二十 / 十万） */
export function cnToNumber(text: string): number | null {
  let total = 0
  let section = 0
  let number = 0
  for (const ch of text) {
    if (ch in CN_DIGITS) {
      number = CN_DIGITS[ch]
    } else if (ch in CN_UNITS) {
      const u = CN_UNITS[ch]
      if (u === 10000) {
        section = (section + number) * u
        total += section
        section = 0
        number = 0
      } else {
        if (number === 0) number = 1
        section += number * u
        number = 0
      }
    } else {
      return null
    }
  }
  return total + section + number
}

/**
 * 内置单位同义组：作者写「七栋」，下一章写「七幢」，不该报冲突。
 * 只收量词级同义，不收换算（里 / 公里 是换算，不是同义）。
 */
export const UNIT_SYNONYM_GROUPS: readonly (readonly string[])[] = [
  ['栋', '幢', '座'],
  ['元', '块', '圆'],
  ['人', '名', '口'],
  ['个', '只', '件'],
  ['里', '里路'],
  ['年', '载'],
  ['天', '日'],
  ['层', '楼'],
]

/** 一条登记值能接受的全部单位写法：主单位 + 自填同义 + 内置同义组 */
export function unitsOf(fact: NumericFactRow): string[] {
  const out: string[] = []
  const push = (u: string | undefined) => {
    const v = (u ?? '').trim()
    if (v && !out.includes(v)) out.push(v)
  }
  push(fact.unit)
  for (const a of fact.unitAliases ?? []) push(a)
  for (const group of UNIT_SYNONYM_GROUPS) {
    if (group.some((g) => out.includes(g))) group.forEach(push)
  }
  return out
}

/** 从一段文字里抽数字；给了单位就只认「数字 + 单位」 */
function extractNumbers(text: string, units: readonly string[]): { raw: string; value: number }[] {
  const out: { raw: string; value: number }[] = []
  const re = /(\d+(?:\.\d+)?)|([零一二两三四五六七八九十百千万]+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    if (units.length) {
      const rest = text.slice(m.index + m[0].length).trimStart()
      const hit = units.find((u) => rest.startsWith(u))
      if (!hit) continue
    }
    const n = m[1] ? Number(m[1]) : cnToNumber(m[2])
    if (n != null && !Number.isNaN(n)) out.push({ raw: m[1] ? m[0] : `${m[0]}${units[0] ?? ''}`, value: n })
  }
  return out
}

/* ---------------- 主入口 ---------------- */

export function runChecks(input: {
  chapters: ChapterRow[]
  characters: CharacterRow[]
  constraints: ConstraintRow[]
  numericFacts: NumericFactRow[]
  config: CheckConfig
  /** 境界名，按力量体系的顺序给（第 0 个最低）。不传就不跑境界跨度检查 */
  tiers?: { name: string }[]
  /** 力量体系的「越级规则」。正文写了越级，这里却空着 → 报「越级没写代价」 */
  jumpRule?: string
  /** 五支柱当前值（含派生项，来自 directionPillars.pillarValues）。不传就不跑定调检查 */
  pillars?: Record<string, string>
}): Issue[] {
  const { chapters, characters, constraints, numericFacts, config } = input
  const sorted = [...chapters].sort((a, b) => a.index - b.index)
  const issues: Issue[] = []

  /* 1. 设定：金手指约束越界候选 */
  for (const rule of constraints) {
    if (!rule.enabled) continue
    if (!(rule.abilityKeyword ?? '').trim() || !(rule.forbidKeyword ?? '').trim()) continue
    for (const ch of sorted) {
      splitParagraphs(ch.content).forEach((p, i) => {
        const a = hitKeyword(p, rule.abilityKeyword)
        const f = hitKeyword(p, rule.forbidKeyword)
        if (!a || !f) return
        issues.push({
          key: `setting|${rule.id}|${ch.id}|${i}`,
          type: 'setting',
          level: 'yellow',
          title: `第 ${ch.index} 章疑似越界：${rule.label || `${a} × ${f}`}`,
          detail: rule.note || '同一段里同时出现了能力词与禁区条件。如果是故意写的例外，标已忽略即可。',
          chapterIndex: ch.index,
          chapterId: ch.id!,
          snippet: p,
          hits: [a, f],
        })
      })
    }
  }

  /* 2. 称谓：同一章混用多种称呼 */
  for (const c of characters) {
    const raw = [c.name, ...(c.aliases ?? [])].map((s) => s.trim()).filter(Boolean)
    // 「陈默」是「陈默师傅」的一部分时只算长的那一个
    const forms = [...new Set(raw)].filter(
      (f) => !raw.some((g) => g !== f && g.length > f.length && g.includes(f)),
    )
    if (forms.length < config.aliasForms) continue
    for (const ch of sorted) {
      const used = forms.filter((f) => (ch.content ?? '').includes(f))
      if (used.length < config.aliasForms) continue
      issues.push({
        key: `alias|${c.id}|${ch.id}`,
        type: 'alias',
        level: 'yellow',
        title: `第 ${ch.index} 章「${c.name}」出现 ${used.length} 种称呼`,
        detail: `本章用了：${used.join(' / ')}。同一章统一一种，避免读者以为是两个人。`,
        chapterIndex: ch.index,
        chapterId: ch.id!,
        snippet: '',
        hits: used,
      })
    }
  }

  /* 3. 时间线：故事天数倒序 */
  let prev: ChapterRow | null = null
  for (const ch of sorted) {
    const day = ch.storyDay ?? null
    if (day == null) continue
    const prevDay = prev?.storyDay ?? null
    if (prev && prevDay != null && day < prevDay) {
      issues.push({
        key: `timeline|${ch.id}`,
        type: 'timeline',
        level: 'red',
        title: `第 ${ch.index} 章时间倒流：标第 ${day} 天，但第 ${prev.index} 章已是第 ${prevDay} 天`,
        detail: '事件先后写反了。要么改章号，要么改故事天数，要么这是回忆章（回忆章请在细纲里标清楚）。',
        chapterIndex: ch.index,
        chapterId: ch.id!,
        snippet: '',
        hits: [],
      })
    }
    prev = ch
  }

  /* 4. 数值：正文数字 vs 登记值（单位认同义，数字认容差） */
  for (const fact of numericFacts) {
    if (!(fact.name ?? '').trim()) continue
    // 没填数（null）的条目不参与校验：拿 0 去比全书，会把正文全判成错
    if (!hasNumericValue(fact.value)) continue
    const units = unitsOf(fact)
    const tol = Math.max(0, Number(fact.tolerance ?? 0) || 0)
    for (const ch of sorted) {
      const paras = splitParagraphs(ch.content)
      // fact.value 是 number | null（null = 这个数值字段没填），这里只看填了值的
      const fv = fact.value
      if (fv == null) continue
      const seen = new Set<number>()
      paras.forEach((p, i) => {
        let from = 0
        for (;;) {
          const at = p.indexOf(fact.name, from)
          if (at < 0) break
          from = at + fact.name.length
          const win = p.slice(Math.max(0, at - 14), Math.min(p.length, at + fact.name.length + 14))
          const found = extractNumbers(win, units)
          if (!found.length || found.some((f) => Math.abs(f.value - fv) <= tol)) continue
          if (seen.has(i)) continue
          seen.add(i)
          issues.push({
            key: `numeric|${fact.id}|${ch.id}|${i}`,
            type: 'numeric',
            level: 'yellow',
            title: `第 ${ch.index} 章「${fact.name}」数值疑似冲突`,
            detail: `登记值：${fact.value}${fact.unit}${tol > 0 ? `（允许 ±${tol}）` : ''}；正文出现：${found
              .map((f) => f.raw)
              .join(' / ')}。`,
            chapterIndex: ch.index,
            chapterId: ch.id!,
            snippet: win,
            hits: [found[0].raw, fact.name],
          })
        }
      })
    }
  }

  /* 5. 境界跨度：同一章里同时出现相差两级以上的境界名 */
  const tiers = (input.tiers ?? []).map((t) => (t.name ?? '').trim()).filter((n) => n.length >= 2)
  if (tiers.length >= 2) {
    for (const ch of sorted) {
      const text = ch.content ?? ''
      if (!text) continue
      const at = tiers.map((name, i) => (text.includes(name) ? i : -1)).filter((i) => i >= 0)
      if (at.length < 2) continue
      const lo = Math.min(...at)
      const hi = Math.max(...at)
      if (hi - lo < 2) continue
      issues.push({
        key: `tier|${ch.id}`,
        type: 'tier',
        level: 'yellow',
        title: `第 ${ch.index} 章境界跨度：${tiers[lo]} ↔ ${tiers[hi]}（隔 ${hi - lo} 级）`,
        detail: '同一章里既写到低境界又写到高境界。如果只是提及往上还有几层，可以忽略；如果是同一个人跳级，中间那几级得补过程。',
        chapterIndex: ch.index,
        chapterId: ch.id!,
        snippet: '',
        hits: [tiers[lo], tiers[hi]],
      })
    }
  }

  /* 6. 越级没写代价：正文明说越级 / 越阶，体系里的「越级规则」却是空的 */
  if (!(input.jumpRule ?? '').trim()) {
    const overRe = /越级|越阶|跨阶|跳级/
    for (const ch of sorted) {
      const text = ch.content ?? ''
      const m = text.match(overRe)
      if (!m) continue
      const at = Math.max(0, (m.index ?? 0) - 12)
      issues.push({
        key: `tierrule|${ch.id}`,
        type: 'tier',
        level: 'yellow',
        title: `第 ${ch.index} 章写了「${m[0]}」，但力量体系没写越级规则`,
        detail: '越级是爽点，代价是设定。去力量体系补一句「能不能越级、代价是什么」，这一条就不会再报。',
        chapterIndex: ch.index,
        chapterId: ch.id!,
        snippet: text.slice(at, at + 40),
        hits: [m[0]],
      })
    }
  }

  /* 7. 定调落地：人称口径 / 情绪内核 / 主题母题 / 黄金三章卖点 */
  if (input.pillars) {
    issues.push(...runPillarChecks({ chapters: sorted, pillars: input.pillars }))
  }

  const order: IssueType[] = ['pillar', 'timeline', 'setting', 'alias', 'numeric', 'tier']
  return issues.sort(
    (a, b) =>
      order.indexOf(a.type) - order.indexOf(b.type) || a.chapterIndex - b.chapterIndex,
  )
}
