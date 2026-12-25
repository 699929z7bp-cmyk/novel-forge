/**
 * 从正文反推设定草案（第 11 批 #16）。
 *
 * 要解决的问题：作者写了三十章，「破晓丹」「巡夜司」这种反复出现的专名一直躺在正文里，
 * 设定表里一条都没有 —— 引用索引查不到它们，「未引用」也在说谎（真正的空是没登记）。
 * 反过来让人去正文里找专名，三十章就是三百万字，找不到。
 *
 * 三条边界（和 ai.ts 一个口径，不靠自觉）：
 *   1. 只出**候选**：本文件不读库、不发请求，调用方拿到列表要人勾选、人点「加入名词表」；
 *   2. 「反推」不等于「创作」：名字必须来自正文原文，注释里带着它是从哪一句里捞出来的；
 *   3. 抽不稳的不给：靠后缀（宗/门/丹/山…）或引号（「」『』“”）认定，宁缺勿滥 ——
 *      一条假名字进名词表，比漏一条更烦人。
 *
 * 词表与后缀表都是数据，`tests/settingReverse.test.ts` 对着它们钉口径。
 */

import type { AiMessage } from './ai'

/** 名词类型：与 options.ts 的 TERM_TYPES 一致 */
export type ReverseType = '地名' | '组织' | '物品' | '概念' | '称谓' | '事件'

export const REVERSE_TYPES: ReverseType[] = ['地名', '组织', '物品', '概念', '称谓', '事件']

/**
 * 对话框里能选的类型：不含「组织」。
 *
 * 反推仍然要认得出宗门 / 世家（否则「巡夜司」这种反复出现的专名永远捞不上来），
 * 所以 REVERSE_TYPES 保留「组织」，用来标记「这条是组织类」；
 * 但名词表不再收组织（去势力栏建），因此这一条只用来提示，不作为可选项。
 */
export const REVERSE_PICK_TYPES: ReverseType[] = REVERSE_TYPES.filter((t) => t !== '组织')

/** 后缀 → 类型。长后缀优先（「宗门」不被「门」抢走） */
const SUFFIX_PAIRS: [string, ReverseType][] = [
  ['宗门', '组织'],
  ['世家', '组织'],
  ['商会', '组织'],
  ['公会', '组织'],
  ['宗', '组织'],
  ['派', '组织'],
  ['殿', '组织'],
  ['阁', '组织'],
  ['堂', '组织'],
  ['会', '组织'],
  ['帮', '组织'],
  ['教', '组织'],
  ['族', '组织'],
  ['司', '组织'],
  ['局', '组织'],
  ['军', '组织'],
  ['盟', '组织'],
  ['府', '组织'],
  ['山', '地名'],
  ['峰', '地名'],
  ['谷', '地名'],
  ['洞', '地名'],
  ['城', '地名'],
  ['村', '地名'],
  ['镇', '地名'],
  ['州', '地名'],
  ['郡', '地名'],
  ['国', '地名'],
  ['域', '地名'],
  ['海', '地名'],
  ['河', '地名'],
  ['湖', '地名'],
  ['岛', '地名'],
  ['关', '地名'],
  ['坊', '地名'],
  ['街', '地名'],
  ['楼', '地名'],
  ['巷', '地名'],
  ['院', '地名'],
  ['塔', '地名'],
  ['林', '地名'],
  ['剑', '物品'],
  ['刀', '物品'],
  ['枪', '物品'],
  ['弓', '物品'],
  ['丹', '物品'],
  ['药', '物品'],
  ['符', '物品'],
  ['阵', '物品'],
  ['钟', '物品'],
  ['铃', '物品'],
  ['镜', '物品'],
  ['玉', '物品'],
  ['牌', '物品'],
  ['令', '物品'],
  ['图', '物品'],
  ['册', '物品'],
  ['诀', '物品'],
  ['经', '物品'],
  ['术', '物品'],
  ['法', '物品'],
  ['功', '物品'],
  ['兽', '物品'],
  ['大人', '称谓'],
  ['先生', '称谓'],
  ['长老', '称谓'],
  ['掌门', '称谓'],
  ['师父', '称谓'],
]

/** 按长度分桶，查一次后缀是 O(3) 次 Map get，不再是每字符排一次序 */
const SUFFIX_BY_LEN = new Map<number, Map<string, ReverseType>>()
for (const [suffix, type] of SUFFIX_PAIRS) {
  const bucket = SUFFIX_BY_LEN.get(suffix.length) ?? new Map<string, ReverseType>()
  bucket.set(suffix, type)
  SUFFIX_BY_LEN.set(suffix.length, bucket)
}
const MAX_SUFFIX = Math.max(...[...SUFFIX_BY_LEN.keys()])

/** 这些词天天出现，但不是设定 */
const STOP = new Set([
  '什么', '怎么', '这个', '那个', '这里', '那里', '自己', '他们', '我们', '你们', '现在', '已经',
  '一个', '没有', '就是', '还是', '但是', '因为', '所以', '如果', '虽然', '然后', '起来', '出来',
  '东西', '事情', '问题', '时候', '地方', '眼睛', '声音', '身上', '心里', '手里', '脸上', '门口',
  '第一', '第二', '第三', '一下', '一点', '一样', '一起', '一边', '不敢', '不知', '不能', '不会',
  '只是', '只有', '可以', '知道', '看着', '听到', '感觉', '仿佛', '似乎', '终于', '忽然', '突然',
  '刚刚', '刚才', '马上', '立刻', '很快', '慢慢', '轻轻', '微微', '整个', '所有', '每个', '其他',
  '什么山', '一座山', '这座山', '那座山', '半座山',
])

/** 名词开头不该是这些字：结构字（这/那/一…）和量词（座/扇/条…）后面跟的是普通名词，不是专名 */
const BAD_HEAD = new Set([
  ...'这那一个几两半大小老新第每各某其余些的了是在把被让向从到和与跟对为',
  ...'座扇条只片块间群支名位头匹张件句声步层根道颗粒双副套',
])

/** 引号里的短语：作者自己标了「这是个专名」 */
const QUOTED = /[「『“"]([^\s「」『』“”"]{2,8})[」』”"]/g

const CN = /[\u4e00-\u9fa5]/

/** 按后缀判类型：长后缀优先；名字至少要有一个字在后缀前面 */
export function typeOfName(name: string): ReverseType | null {
  for (let len = Math.min(MAX_SUFFIX, name.length - 1); len >= 1; len--) {
    const type = SUFFIX_BY_LEN.get(len)?.get(name.slice(-len))
    if (type) return type
  }
  return null
}

export interface ReverseChapter {
  index: number
  content?: string | null
}

export interface ReverseCandidate {
  /** 正文里的原词 */
  name: string
  /** 类型：按后缀推的，用户可以在列表里改 */
  type: ReverseType
  /** 全书出现次数 */
  count: number
  /** 第一次出现的章号（从 1 起） */
  firstIndex: number
  /** 依据句：第一次出现所在的那一句，截到 60 字 */
  quote: string
}

export interface ReverseOptions {
  /** 至少出现几次才算候选（默认 3；引号里的词也按这个口径） */
  minCount?: number
  /** 最多给多少条（默认 20） */
  limit?: number
  /** 已知的名字（名词正名 + 别名 + 势力名 + 人物名 + 金手指名）：这些不再提 */
  known?: string[]
}

/** 取第一次出现所在的那一句（按中文标点切），截到 60 字 */
function quoteOf(text: string, name: string): string {
  const at = text.indexOf(name)
  if (at < 0) return ''
  const left = Math.max(
    text.lastIndexOf('。', at),
    text.lastIndexOf('！', at),
    text.lastIndexOf('？', at),
    text.lastIndexOf('\n', at),
  )
  let right = text.length
  for (const ch of ['。', '！', '？', '\n']) {
    const i = text.indexOf(ch, at)
    if (i >= 0 && i < right) right = i
  }
  const s = text.slice(left + 1, right).trim()
  return s.length > 60 ? `${s.slice(0, 60)}…` : s
}

/** 从一段正文里起 2–6 字的头，看结尾能否对上后缀 */
function scanNames(text: string, onHit: (name: string) => void) {
  const chars = [...text]
  for (let i = 0; i < chars.length; i++) {
    const head = chars[i]
    if (!CN.test(head) || BAD_HEAD.has(head)) continue
    for (let len = 2; len <= 6 && i + len <= chars.length; len++) {
      const name = chars.slice(i, i + len).join('')
      if (!CN.test(name[name.length - 1])) break
      if (!typeOfName(name)) continue
      if (STOP.has(name)) continue
      onHit(name)
    }
  }
}

/**
 * 从正文里反推候选名词。
 *
 * 只认两种证据：
 *   1. 引号里出现过的短语（作者自己标了专名）；
 *   2. 带后缀的四类专名（宗/门/丹/山…），开头不能是「这/那/一/座…」这类结构字。
 * 然后按「已知」「被更长的候选整段盖住」两条规则清一遍，按出现次数排序。
 */
export function extractCandidates(chapters: ReverseChapter[], opts: ReverseOptions = {}): ReverseCandidate[] {
  const minCount = opts.minCount ?? 3
  const limit = opts.limit ?? 20
  const known = (opts.known ?? []).map((s) => s.trim()).filter(Boolean)

  const list = [...chapters].sort((a, b) => a.index - b.index)
  const stat = new Map<string, { count: number; firstIndex: number; quote: string }>()
  const bump = (name: string, index: number, quote: string) => {
    const cur = stat.get(name)
    if (cur) cur.count += 1
    else stat.set(name, { count: 1, firstIndex: index, quote })
  }

  for (const ch of list) {
    const text = ch.content ?? ''
    if (!text) continue
    for (const m of text.matchAll(QUOTED)) {
      const name = m[1].trim()
      if (!name || STOP.has(name) || !CN.test(name)) continue
      bump(name, ch.index, quoteOf(text, name))
    }
    scanNames(text, (name) => bump(name, ch.index, quoteOf(text, name)))
  }

  // 已知：正名 / 别名整词命中；已知名字里包含的短词也不算（「青云」之于「青云宗」）
  const isKnown = (name: string) => known.some((k) => k === name || (k.length > name.length && k.includes(name)))

  const out: ReverseCandidate[] = []
  for (const [name, s] of stat) {
    if (isKnown(name)) continue
    if (s.count < minCount) continue
    out.push({ name, type: typeOfName(name) ?? '概念', count: s.count, firstIndex: s.firstIndex, quote: s.quote })
  }

  // 被更长的候选整段盖住（且次数不更多）的短词不要：「青云宗门」在，「青云宗」就不必单列
  const kept = out.filter(
    (c) => !out.some((o) => o !== c && o.name.length > c.name.length && o.name.includes(c.name) && o.count >= c.count),
  )
  kept.sort((a, b) => b.count - a.count || a.firstIndex - b.firstIndex || a.name.localeCompare(b.name))
  return kept.slice(0, limit)
}

/* ---------------- 让 AI 补定义（可选） ---------------- */

export interface ReverseDraft {
  name: string
  type: ReverseType
  definition: string
}

const REVERSE_SYSTEM = [
  '你是中文小说的设定台账助理：只根据正文原文给专名写一句定义，不创作新设定。',
  '输出严格 JSON 数组，不要代码块、不要解释。每个元素：{"name":"原词","type":"地名|组织|物品|概念|称谓|事件","definition":"一句定义"}。',
  'definition 必须是 15–50 个汉字的一句话，写清「它是什么、在这本书里用来干什么」，只能依据正文里出现过的事实；正文没交代用途就写「正文未交代用途」。',
  'name 必须与给定原词一模一样，不许改字、不许缩写。',
].join('\n')

/** 给模型的提示词：正文片段 + 已登记的设定（避免它把已有的东西再写一遍） */
export function reverseMessages(names: string[], excerpts: string, known: string[]): AiMessage[] {
  const user = [
    `请给下面 ${names.length} 个正文里出现的专名各写一句定义。`,
    `原词：${names.join('、')}`,
    known.length ? `已经登记过的设定（不要重复，也不要和它们矛盾）：${known.slice(0, 60).join('、')}` : '',
    `正文片段：\n${excerpts.slice(0, 4000)}`,
  ]
    .filter(Boolean)
    .join('\n\n')
  return [
    { role: 'system', content: REVERSE_SYSTEM },
    { role: 'user', content: user },
  ]
}

/**
 * 解析模型返回：容错到「能用就行」——
 * 去掉 ```json 包裹、接受单个对象、丢掉 name 不在名单里 / definition 为空的项。
 */
export function parseReverseDrafts(raw: string, allowed: string[]): ReverseDraft[] {
  const text = raw
    .replace(/^\s*```(?:json)?/i, '')
    .replace(/```\s*$/, '')
    .trim()
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    // 模型偶尔在 JSON 前后加一句话：抓第一个 [ ... ] 或 { ... }
    const m = text.match(/[[{][\s\S]*[\]}]/)
    if (!m) throw new Error('模型返回的不是 JSON')
    data = JSON.parse(m[0])
  }
  const arr = Array.isArray(data) ? data : [data]
  const out: ReverseDraft[] = []
  const seen = new Set<string>()
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const name = String(rec.name ?? '').trim()
    const def = String(rec.definition ?? '').trim()
    if (!name || !def || !allowed.includes(name) || seen.has(name)) continue
    seen.add(name)
    const type = String(rec.type ?? '').trim() as ReverseType
    out.push({ name, type: REVERSE_TYPES.includes(type) ? type : '概念', definition: def })
  }
  return out
}
