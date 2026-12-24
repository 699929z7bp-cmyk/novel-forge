/**
 * 五支柱落地检查：把方向页定下的口径，变成能在正文上判定的规则。
 *
 * 为什么需要它：0.1.74 那批把「五支柱」做成了一张体检表，但它只活在自己的页面里——
 * 作者在方向页写「第一人称」「情绪内核是肃杀」「黄金三章要兑现三个卖点」，
 * 写完三章正文，没有任何地方回头看这几句话有没有落到纸上。定调变成了填表。
 *
 * 四条规则，都是「口径说了、正文没做到」这种可判定的事：
 *   1) 人称口径（narr.pov）：声明第一人称却整章没有「我」；声明第三人称却整章「我」压过「他/她」
 *   2) 情绪内核（emo.core）：过半章节没有出现这类情绪词
 *   3) 主题母题（core.theme）：前 3 章没提到母题；全书一次都没提
 *   4) 黄金三章卖点（sell.list）：前 3 章一条卖点都没兑现 / 3 条只兑现 1 条
 *
 * 刻意的保守：
 * - 词表命中才报，判不了就跳过（宁可漏报，不制造一排「疑似」让作者去点忽略）；
 * - 关键词从作者原话里切，切不出可用词就整条规则不跑；
 * - 章节太短（< 100 字）不参与统计，避免刚开个头就被判「没写」。
 *
 * 纯函数，不 import Dexie，可直接单测。
 */

export interface PillarChapter {
  /** 章节主键：checks 里的章节可能还没落库（无 id），所以可选 */
  id?: number
  index: number
  content: string
}

export type PillarRuleKey = 'pov' | 'emo' | 'theme' | 'sell'

export const PILLAR_RULES: { key: PillarRuleKey; label: string; pillar: string; hint: string }[] = [
  { key: 'pov', label: '人称口径', pillar: '叙事', hint: '声明的人称和正文实际人称对不上' },
  { key: 'emo', label: '情绪内核', pillar: '情绪', hint: '过半章节没喂到定的那口情绪' },
  { key: 'theme', label: '主题母题', pillar: '定调', hint: '前 3 章没提母题，或全书一次没提' },
  { key: 'sell', label: '黄金三章卖点', pillar: '卖点', hint: '前 3 章没兑现卖点清单' },
]

/** 与 checks.ts 的 Issue 同形；单独声明是为了不产生循环 import */
export interface PillarIssue {
  key: string
  type: 'pillar'
  level: 'red' | 'yellow'
  title: string
  detail: string
  chapterIndex: number
  chapterId: number
  snippet: string
  hits: string[]
}

const MIN_CHAPTER_CHARS = 100

const countOf = (text: string, re: RegExp) => (text.match(re) ?? []).length

const charLen = (s: string) => [...s].length

const clip = (s: string, at = 0, len = 40) => s.slice(Math.max(0, at), Math.max(0, at) + len)

/* ---------------- 关键词切分 ---------------- */

const STOP = new Set([
  '一个', '这个', '那个', '什么', '怎么', '以及', '还是', '就是', '不是', '可以',
  '我们', '他们', '自己', '故事', '小说', '读者', '这本', '一本', '最后', '然后',
])

/**
 * 从作者原话里切出可检索的关键词：
 * 「复仇与认命」→ 复仇 / 认命；「退婚逆袭」→ 退婚逆袭 + 退婚 / 逆袭；
 * 长句按 2 字滑窗兜底，切不出东西就返回空数组（调用方据此跳过规则）。
 */
export function keywordsOf(text: string): string[] {
  const out: string[] = []
  const push = (w: string) => {
    const t = w.trim()
    if (t.length < 2 || STOP.has(t) || out.includes(t)) return
    out.push(t)
  }
  for (const raw of String(text ?? '').split(/[^\u4e00-\u9fa5A-Za-z0-9]+/)) {
    const seg = raw.trim()
    if (!seg) continue
    if (charLen(seg) <= 6) push(seg)
    if (charLen(seg) >= 4) {
      const chars = [...seg]
      // 步进 1 而不是 2：'复仇与认命' 要能切出「认命」，否则带连词的母题整条规则都失效
      for (let i = 0; i + 2 <= chars.length && out.length < 16; i++) push(chars.slice(i, i + 2).join(''))
    }
    if (out.length >= 16) break
  }
  return out.slice(0, 16)
}

/* ---------------- 情绪词表 ---------------- */

/** 只用最常见、指向明确的词；生僻词不进表，宁可漏报 */
const EMO_LEX: { key: string; words: string[] }[] = [
  { key: '爽', words: ['打脸', '碾压', '反杀', '解气', '扬眉', '痛快', '爽'] },
  { key: '燃', words: ['热血', '怒吼', '爆发', '冲锋', '豁出去', '燃'] },
  { key: '虐', words: ['哭', '泪', '心口', '疼', '绝望', '刀割'] },
  { key: '甜', words: ['心动', '脸红', '甜', '抱', '亲', '温柔'] },
  { key: '悬疑', words: ['疑', '诡', '谜', '寒意', '不对劲', '尸'] },
  { key: '悲', words: ['死', '葬', '遗', '遗憾', '空荡'] },
  { key: '肃杀', words: ['杀', '肃', '刀', '血', '冷'] },
  { key: '温情', words: ['暖', '家', '饭', '灯', '笑'] },
]

export function emotionOf(core: string): { key: string; words: string[] } | null {
  const t = String(core ?? '').trim()
  if (!t) return null
  const byKey = EMO_LEX.find((e) => t.includes(e.key))
  if (byKey) return byKey
  return EMO_LEX.find((e) => e.words.some((w) => t.includes(w))) ?? null
}

/* ---------------- 规则 ---------------- */

const firstPerson = (pov: string) => /第一人称|第一人稱/.test(pov) || /^我(称)?$/.test(pov.trim())
const thirdPerson = (pov: string) => /第三人称|第三人稱/.test(pov)

function povIssues(chapters: PillarChapter[], pov: string): PillarIssue[] {
  const out: PillarIssue[] = []
  const isFirst = firstPerson(pov)
  const isThird = !isFirst && thirdPerson(pov)
  if (!isFirst && !isThird) return out

  for (const ch of chapters) {
    const text = ch.content ?? ''
    if (charLen(text) < MIN_CHAPTER_CHARS) continue
    const me = countOf(text, /我/g)

    if (isFirst) {
      if (me === 0) {
        out.push({
          key: `pillar|pov|${ch.id}`,
          type: 'pillar',
          level: 'yellow',
          title: `第 ${ch.index} 章按第一人称写，整章却没出现「我」`,
          detail: `方向页的人称口径是「${pov}」。这一章通篇没有「我」，读者会以为是别人的视角。要么改回第一人称叙述，要么把口径改成第三人称（方向页 · 五支柱 · 叙事）。`,
          chapterIndex: ch.index,
          chapterId: ch.id ?? -1,
          snippet: clip(text, 0, 40),
          hits: ['我'],
        })
      }
      continue
    }

    // 第三人称：对话里出现「我」很正常，所以要求「我」数量明显偏多、且压过他/她
    const he = countOf(text, /他|她/g)
    if (me >= 12 && me >= he * 3) {
      out.push({
        key: `pillar|pov|${ch.id}`,
        type: 'pillar',
        level: 'yellow',
        title: `第 ${ch.index} 章「我」出现 ${me} 次、「他/她」只有 ${he} 次，像滑回第一人称`,
        detail: `方向页定的是「${pov}」。如果这一章是主角内心独白专场，可以忽略；如果本来是第三人称叙述，把「我」改回「他」更稳。`,
        chapterIndex: ch.index,
        chapterId: ch.id ?? -1,
        snippet: clip(text, 0, 40),
        hits: ['我'],
      })
    }
  }
  return out
}

function emoIssues(chapters: PillarChapter[], core: string): PillarIssue[] {
  const lex = emotionOf(core)
  if (!lex) return []
  const written = chapters.filter((c) => charLen(c.content ?? '') >= MIN_CHAPTER_CHARS)
  if (written.length < 2) return []
  const hit = (c: PillarChapter) => lex.words.some((w) => (c.content ?? '').includes(w))
  const covered = written.filter(hit)
  if (covered.length / written.length >= 0.5) return []
  const firstMiss = written.find((c) => !hit(c)) ?? written[0]
  return [
    {
      key: `pillar|emo|${firstMiss.id}`,
      type: 'pillar',
      level: 'yellow',
      title: `情绪内核「${core}」只落在 ${covered.length}/${written.length} 章`,
      detail: `方向页把情绪内核定成「${core}」，但过半章节里找不到这一类词。要么在动作、环境、台词里把它写出来，要么承认这本书喂的不是这口情绪，回方向页改内核。`,
      chapterIndex: firstMiss.index,
      chapterId: firstMiss.id ?? -1,
      snippet: clip(firstMiss.content ?? '', 0, 40),
      hits: [core],
    },
  ]
}

function themeIssues(chapters: PillarChapter[], theme: string): PillarIssue[] {
  const kws = keywordsOf(theme)
  if (!kws.length) return []
  const written = chapters.filter((c) => charLen(c.content ?? '') >= MIN_CHAPTER_CHARS)
  if (!written.length) return []
  const has = (c: PillarChapter) => kws.some((k) => (c.content ?? '').includes(k))
  const allHit = written.filter(has)
  const first = written[0]

  if (allHit.length === 0) {
    return [
      {
        key: 'pillar|theme|book',
        type: 'pillar',
        level: 'red',
        title: `全书 ${written.length} 章都没提主题母题（${kws.slice(0, 2).join(' / ')}）`,
        detail: `方向页写的母题是「${theme}」。已经写了 ${written.length} 章，正文里一次都没落到这个词上。母题不必直说，但得有人物选择的痕迹——否则读者读完说不出这本书在讲什么。`,
        chapterIndex: first.index,
        chapterId: first.id ?? -1,
        snippet: clip(first.content ?? '', 0, 40),
        hits: kws.slice(0, 2),
      },
    ]
  }

  const head = written.slice(0, 3)
  if (!head.some(has)) {
    return [
      {
        key: 'pillar|theme|head',
        type: 'pillar',
        level: 'yellow',
        title: `前 ${head.length} 章没碰到主题母题（${kws.slice(0, 2).join(' / ')}）`,
        detail: `母题「${theme}」在后面 ${allHit.length} 章出现过，但开篇三章没露头。开篇要让读者隐约摸到这本书真正在讲什么，哪怕只是一句台词。`,
        chapterIndex: first.index,
        chapterId: first.id ?? -1,
        snippet: clip(first.content ?? '', 0, 40),
        hits: kws.slice(0, 2),
      },
    ]
  }
  return []
}

function sellIssues(chapters: PillarChapter[], list: string): PillarIssue[] {
  const lines = String(list ?? '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
  if (!lines.length) return []
  const written = chapters.filter((c) => charLen(c.content ?? '') >= MIN_CHAPTER_CHARS)
  if (!written.length) return []
  const head = written.slice(0, 3)
  const headText = head.map((c) => c.content ?? '').join('\n')
  const kwsPerLine = lines.map(keywordsOf)
  const hitLines = lines.filter((_, i) => kwsPerLine[i].some((k) => headText.includes(k)))
  const first = head[0]

  if (hitLines.length === 0) {
    const kws = kwsPerLine.flat().slice(0, 3)
    return [
      {
        key: 'pillar|sell|none',
        type: 'pillar',
        level: 'yellow',
        title: `黄金三章一条卖点都没兑现（清单 ${lines.length} 条）`,
        detail: `方向页列的卖点是：${lines.slice(0, 3).join(' / ')}。前 ${head.length} 章的正文里找不到对应内容。卖点不是写在简介里的口号，前三章得让读者亲眼看到一次。`,
        chapterIndex: first.index,
        chapterId: first.id ?? -1,
        snippet: clip(first.content ?? '', 0, 40),
        hits: kws.length ? kws : lines.slice(0, 2),
      },
    ]
  }

  if (lines.length >= 3 && hitLines.length === 1) {
    const miss = lines.filter((l) => !hitLines.includes(l)).slice(0, 2)
    return [
      {
        key: 'pillar|sell|one',
        type: 'pillar',
        level: 'yellow',
        title: `3 条卖点只兑现 1 条，前 3 章漏了：${miss.join(' / ')}`,
        detail: '开篇三章至少要露两条卖点，读者才知道这本书凭什么值得追。漏的那条要么往前挪，要么从清单里去掉。',
        chapterIndex: first.index,
        chapterId: first.id ?? -1,
        snippet: clip(first.content ?? '', 0, 40),
        hits: miss.slice(0, 2),
      },
    ]
  }
  return []
}

/** 主入口：吃章节正文 + 五支柱当前值（含派生项），吐待确认问题 */
export function runPillarChecks(input: {
  chapters: PillarChapter[]
  pillars: Record<string, string>
}): PillarIssue[] {
  const chapters = [...input.chapters].sort((a, b) => a.index - b.index)
  if (!chapters.some((c) => charLen(c.content ?? '') >= MIN_CHAPTER_CHARS)) return []
  const v = input.pillars ?? {}
  const out: PillarIssue[] = [
    ...povIssues(chapters, v['narr.pov'] ?? ''),
    ...emoIssues(chapters, v['emo.core'] ?? ''),
    ...themeIssues(chapters, v['core.theme'] ?? ''),
    ...sellIssues(chapters, v['sell.list'] ?? ''),
  ]
  return out.sort((a, b) => (a.level === b.level ? a.chapterIndex - b.chapterIndex : a.level === 'red' ? -1 : 1))
}

/** 四类各报了几条：给总览那格用「3 类有问题」这种话 */
export function pillarRuleCounts(issues: PillarIssue[]): Record<PillarRuleKey, number> {
  const out: Record<PillarRuleKey, number> = { pov: 0, emo: 0, theme: 0, sell: 0 }
  for (const i of issues) {
    const k = i.key.split('|')[1] as PillarRuleKey
    if (k in out) out[k] += 1
  }
  return out
}
