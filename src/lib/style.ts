import type { ChapterRow } from '../db/types'
import { countWords } from './rules'

/**
 * 文风体检：三样机器能数、人一眼能判断的东西。
 * 只负责「数出来」，不判对错 —— 重复可能是刻意的复调，也可能是复制粘贴。
 */

export type StyleChapter = Pick<ChapterRow, 'index' | 'content'>

/** 按句末标点和换行切句，砍掉开头的引号、破折号这些修饰 */
export function splitSentences(text: string): string[] {
  return text
    .split(/[。！？!?…]+|\n+/)
    .map((s) => s.replace(/^[\s“”"'‘’《》【】〈〉—\-·、，,.;；:：]+/, '').trim())
    .filter((s) => countWords(s) >= 2)
}

const keyOf = (s: string) => s.replace(/[\s\p{P}]/gu, '')

export interface RepeatSentence {
  /** 第一次出现时的原句（可能带前后文差异，取第一次的写法） */
  text: string
  count: number
  chapterIndex: number
  /** 这句出现过的章，升序 */
  chapters: number[]
}

/** 同一句话原样出现两次以上（默认按去标点后 ≥10 字算，太短的「知道」不算重复） */
export function repeatSentences(chapters: StyleChapter[], minLen = 10, limit = 6): RepeatSentence[] {
  const map = new Map<string, { text: string; count: number; chapters: Set<number> }>()
  for (const c of chapters) {
    for (const s of splitSentences(c.content)) {
      const key = keyOf(s)
      if (key.length < minLen) continue
      const row = map.get(key)
      if (row) {
        row.count += 1
        row.chapters.add(c.index)
      } else {
        map.set(key, { text: s, count: 1, chapters: new Set([c.index]) })
      }
    }
  }
  return [...map.values()]
    .filter((r) => r.count >= 2)
    .sort((a, b) => b.count - a.count || b.text.length - a.text.length)
    .slice(0, limit)
    .map((r) => {
      const chapters = [...r.chapters].sort((a, b) => a - b)
      return { text: r.text, count: r.count, chapterIndex: chapters[0], chapters }
    })
}

export interface PetPhrase {
  word: string
  count: number
  /** 每千字出现几次，跨章长度可比 */
  per1000: number
  chapterIndex: number
}

/** 首尾是这些字的串基本是语法碎片（「的话」「了一」），不算口头禅 */
const STOP = new Set(
  (
    '的了着过是在有没不也就都和与但而被把让给个这那你我他她它们要会能可对从向往还又再才只已经将并如若则其所之为以於地得一下里中上下前后时说'
  ).split(''),
)

/**
 * 偏密的词：2–4 字串里出现频次明显高的那些。
 * 中文没有分词器，这里用 n-gram + 虚词首尾过滤，专门抓重复用词，不追求严格的词性。
 */
/** 偏密的词：2–4 字串里出现频次明显高的那些。
 * 中文没有分词器，这里用 n-gram + 虚词首尾过滤，专抓重复用词，不追求严格词性。
 */
export function petPhrases(chapters: StyleChapter[], limit = 8): PetPhrase[] {
  const total = chapters.reduce((n, c) => n + countWords(c.content), 0)
  if (total < 200) return []

  // 整句复制粘贴的段落先剔掉：同一句只算一次，否则一个复制 30 次的句子会把词频灌成假高频
  const seen = new Set<string>()
  const map = new Map<string, { count: number; first: number }>()
  for (const c of chapters) {
    for (const s of splitSentences(c.content)) {
      const k = keyOf(s)
      if (seen.has(k)) continue
      seen.add(k)
      for (const run of s.replace(/[^\u4e00-\u9fa5]+/g, ' ').split(/\s+/)) {
        for (let n = 2; n <= 4; n++) {
          for (let i = 0; i + n <= run.length; i++) {
            const w = run.slice(i, i + n)
            if (STOP.has(w[0]) || STOP.has(w[n - 1])) continue
            const row = map.get(w)
            if (row) row.count += 1
            else map.set(w, { count: 1, first: c.index })
          }
        }
      }
    }
  }

  // 每个词每 1500 字至少 3 次才算「偏密」，短篇不硬凑
  const minCount = Math.max(3, Math.round((total / 1500) * 3))
  const cands = [...map.entries()]
    .filter(([, r]) => r.count >= minCount)
    .sort((a, b) => b[1].count - a[1].count || b[0].length - a[0].length)

  // 边界稳定性：更长的串以它开头/结尾且次数不相上下，说明它只是那句长话里的碎片（「示栏上多」之于「告示栏上多」）
  const edge = new Map<string, number>()
  for (const [w, r] of cands) {
    if (w.length < 3) continue
    for (const part of [w.slice(0, w.length - 1), w.slice(1)]) {
      edge.set(part, Math.max(edge.get(part) ?? 0, r.count))
    }
  }

  const picked: string[] = []
  for (const [w, r] of cands) {
    if ((edge.get(w) ?? 0) >= r.count * 0.8) continue
    if (picked.some((q) => q.includes(w) || w.includes(q))) continue
    picked.push(w)
    if (picked.length >= limit) break
  }

  return picked.map((w) => {
    const r = map.get(w)!
    return { word: w, count: r.count, per1000: Math.round((r.count / total) * 1000 * 10) / 10, chapterIndex: r.first }
  })
}
export interface OpenerRun {
  chapterIndex: number
  /** 连续段落共同的开头两字 */
  opener: string
  /** 连续了几段 */
  length: number
}

/** 连着好几段都用同样的两个字起头（「陈默…陈默…陈默…」），读起来会平 */
export function sameOpeners(chapters: StyleChapter[], minRun = 3, limit = 6): OpenerRun[] {
  const out: OpenerRun[] = []
  for (const c of chapters) {
    const paras = c.content
      .split(/\n+/)
      .map((p) => p.replace(/^[\s“”"'‘’]+/, '').trim())
      .filter((p) => countWords(p) >= 6)

    let i = 0
    while (i < paras.length) {
      const head = paras[i].slice(0, 2)
      let j = i + 1
      while (j < paras.length && paras[j].slice(0, 2) === head) j++
      if (j - i >= minRun) out.push({ chapterIndex: c.index, opener: head, length: j - i })
      i = j
    }
  }
  return out.sort((a, b) => b.length - a.length || a.chapterIndex - b.chapterIndex).slice(0, limit)
}
