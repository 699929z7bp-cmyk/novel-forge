/**
 * 朗读校对的断句（第 10 批 E-1）。
 *
 * 只做一件事：把正文切成一串「首尾相接、一个字都不丢」的句子。
 * 朗读靠它排队，高亮靠它的 start/end 上底纹 —— 丢一个字，后面整段都会错位，
 * 所以这里宁可句子长一点，也绝不在中间跳字。
 */

export interface Sentence {
  start: number
  end: number
  text: string
}

/** 句末：中文句号问号叹号、省略号、分号，后面可能还挂着收引号 */
const TAIL = /[。！？!?…；;\n]/
/** 想切第 60 个字时，往前找最近的一个逗号；找不到就硬切（免得一口气读不完） */
const SOFT = /[，、,：:—]/
const MAX = 60

/**
 * 断句：先按句末切，太长的句子再按逗号切，仍然太长就硬切。
 * 返回的切片拼起来必须等于原文（单测盯着这条）。
 */
export function splitSentences(text: string, maxLen = MAX): Sentence[] {
  const out: Sentence[] = []
  if (!text) return out
  let start = 0
  let i = 0
  const push = (end: number) => {
    if (end <= start) return
    out.push({ start, end, text: text.slice(start, end) })
    start = end
  }
  while (i < text.length) {
    const ch = text[i]
    if (TAIL.test(ch)) {
      // 把紧跟的收引号、收括号一起吃掉，别让下一句从「」」开头
      let end = i + 1
      while (end < text.length && /[」』”"’）)]/.test(text[end])) end++
      // 连续的空行并进这一句，避免读出「空一句」
      while (end < text.length && text[end] === '\n') end++
      push(end)
      i = end
      continue
    }
    if (i - start >= maxLen) {
      // 超长句：从 maxLen 处往回找逗号
      const window = text.slice(start, i)
      let cut = -1
      for (let k = window.length - 1; k > window.length * 0.4; k--) {
        if (SOFT.test(window[k])) {
          cut = start + k + 1
          break
        }
      }
      push(cut > start ? cut : i)
      i = start
      continue
    }
    i++
  }
  push(text.length)
  return out
}

/** 光标落在第几句（「从光标处开始」用）；越界给最后一句 */
export function sentenceAt(sentences: Sentence[], offset: number): number {
  if (!sentences.length) return -1
  for (let k = 0; k < sentences.length; k++) {
    if (offset < sentences[k].end) return k
  }
  return sentences.length - 1
}

export const TTS_RATES = [0.8, 1, 1.2] as const
export type TtsRate = (typeof TTS_RATES)[number]

export function normalizeRate(v: string | null | undefined): TtsRate {
  const n = Number(v)
  return n === 0.8 || n === 1.2 ? n : 1
}
