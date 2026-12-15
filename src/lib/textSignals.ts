/**
 * 正文取样：只算几个可解释的数，不保留原文。
 *
 * 为什么要先去掉引号里的内容：第一人称书里的对话也满是「我」，
 * 不去引号会把「角色在说话」误判成「叙述者是我」。
 */
export interface ChapterSignals {
  /** 非空白字符数 */
  words: number
  /** 句数（按中文句末标点与换行切） */
  sentences: number
  /** 平均句长（字/句），保留 1 位小数 */
  avgSentence: number
  /** 每百字出现多少个「的」：形容词密度的代理指标 */
  dePer100: number
  /** 引号外的「我 / 我们」次数 */
  first: number
  /** 引号外的「他 / 她 / 他们 / 她们」次数 */
  third: number
}

const QUOTES = /[“"「『][\s\S]*?[”"」』]/g

export function chapterSignals(text: string): ChapterSignals {
  const raw = String(text ?? '')
  const narration = raw.replace(QUOTES, '')
  const words = raw.replace(/[\s\p{P}\p{S}]/gu, '').length
  const sentences = (raw.match(/[。！？!?…]+|\n+/g) ?? []).length
  const avgSentence = sentences > 0 ? Math.round((words / sentences) * 10) / 10 : words
  const dePer100 = words > 0 ? Math.round((raw.match(/的/g)?.length ?? 0) / words * 1000) / 10 : 0
  const first = (narration.match(/我们|我/g) ?? []).length
  const third = (narration.match(/他们|她们|他|她/g) ?? []).length
  return { words, sentences, avgSentence, dePer100, first, third }
}

export interface ManuscriptStyle {
  /** 有正文、且超过 200 字的章数 */
  chapters: number
  /** 按字数加权后的平均句长 */
  avgSentence: number
  /** 全书每百字「的」字密度 */
  dePer100: number
  /** 第一人称叙述明显占优的章号 */
  firstChapters: number[]
  /** 第三人称叙述明显占优的章号 */
  thirdChapters: number[]
}

/** 一章算「明显第一 / 第三人称」的门槛：至少 3 次，且是另一边的 1.5 倍 */
export function voiceOf(s: ChapterSignals): 'first' | 'third' | 'mixed' {
  if (s.first >= 3 && s.first >= s.third * 1.5) return 'first'
  if (s.third >= 3 && s.third >= s.first * 1.5) return 'third'
  return 'mixed'
}

export function styleOf(rows: Array<{ index: number; signals?: ChapterSignals }>): ManuscriptStyle {
  let chapters = 0
  let words = 0
  let weighted = 0
  let de = 0
  const firstChapters: number[] = []
  const thirdChapters: number[] = []
  for (const row of rows) {
    const s = row.signals
    if (!s || s.words < 200) continue
    chapters += 1
    words += s.words
    weighted += s.avgSentence * s.words
    de += (s.dePer100 / 100) * s.words
    const voice = voiceOf(s)
    if (voice === 'first') firstChapters.push(row.index)
    if (voice === 'third') thirdChapters.push(row.index)
  }
  return {
    chapters,
    avgSentence: words > 0 ? Math.round((weighted / words) * 10) / 10 : 0,
    dePer100: words > 0 ? Math.round((de / words) * 1000) / 10 : 0,
    firstChapters,
    thirdChapters,
  }
}

/** 已经拿到完整章节行时用：现场取样，不额外读一次库 */
export function styleOfContent(rows: Array<{ index: number; content?: string }>): ManuscriptStyle {
  return styleOf(rows.map((r) => ({ index: r.index, signals: chapterSignals(r.content ?? '') })))
}
