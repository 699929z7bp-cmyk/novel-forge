/**
 * 人物 → 正文的实测索引（B1 / C-P0-1）。
 *
 * 为什么要单独一层：人物页以前不读 `chapters`，「首次出场章」是个手填数字，
 * 于是它给出「第 1 章出场」，而正文里这个人一次都没出现；总览页却把他算进
 * 「一次都没在正文出场」。同一本书、同一个人、两个相反结论。
 *
 * 口径（与设定页引用索引同一套，`settingIndex` 的 AC 自动机 + `wordsOf` 短词保护）：
 *   - 名字 = 正名 + 别名；别名是正名子串时只留长的（「青云」之于「青云宗」）；
 *   - 被更长的命中整段盖住的短词不计（「沈砚之」在，「沈砚」不多算一次）；
 *   - 按码点计数，一章里出现两次就是两次。
 *
 * 本文件纯函数，不读库、不发请求；页面负责把 chapters 传进来。
 */

import type { ID } from '../db/types'
import { buildAutomaton, countMatches, wordsOf } from './settingIndex'

export interface CharSeen {
  id: ID
  /** 正文实测首现章（从 1 起）；一次都没出现就是 null */
  firstSeen: number | null
  /** 正文实测最后一次出现的章 */
  lastSeen: number | null
  /** 全书累计出现次数（正名 + 别名） */
  hitCount: number
  /** 首现那一句，截到 60 字；没出现就是空串 */
  evidence: string
}

export type CharSeenMap = Map<ID, CharSeen>

export interface SeenCharacter {
  id?: ID
  name?: string | null
  aliases?: string[] | null
}

export interface SeenChapter {
  index?: number | null
  content?: string | null
}

/** 取第一次出现所在的那一句（按中文标点切），截到 60 字 */
function sentenceAt(text: string, at: number): string {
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

/**
 * 算每个人物在正文里的首现 / 末现 / 次数 / 依据句。
 *
 * 返回的 Map 只含「正文里至少出现过一次」的人；没出现的人查不到，
 * 页面要用 `seen.get(id)?.firstSeen ?? null` 判「正文未出现」——
 * 故意不塞一堆 null，省得调用方以为「有记录 = 出现过」。
 */
export function characterSeen(characters: SeenCharacter[], chapters: SeenChapter[]): CharSeenMap {
  const out: CharSeenMap = new Map()
  const words = new Map<string, string[]>()
  const patterns: { key: string; word: string }[] = []
  for (const c of characters) {
    if (c.id == null) continue
    const list = wordsOf(String(c.name ?? ''), c.aliases)
    if (!list.length) continue
    const key = String(c.id)
    words.set(key, list)
    for (const w of list) patterns.push({ key, word: w })
  }
  if (!patterns.length) return out
  const nodes = buildAutomaton(patterns)

  const ordered = [...chapters]
    .filter((c) => (c.content ?? '').trim().length > 0)
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))

  for (const ch of ordered) {
    const text = ch.content ?? ''
    const index = ch.index ?? 0
    const counts = countMatches(nodes, text)
    if (!counts.size) continue
    for (const [key, n] of counts) {
      const id = Number(key)
      const cur = out.get(id)
      if (cur) {
        cur.hitCount += n
        cur.lastSeen = index
        continue
      }
      // 首现：在这章里找最早出现的那个词，取它所在的句子当依据
      let at = -1
      for (const w of words.get(key) ?? []) {
        const i = text.indexOf(w)
        if (i >= 0 && (at < 0 || i < at)) {
          at = i
        }
      }
      out.set(id, {
        id,
        firstSeen: index,
        lastSeen: index,
        hitCount: n,
        evidence: at >= 0 ? sentenceAt(text, at) : '',
      })
    }
  }
  return out
}

/** 正文里一次都没出现的人（含没名字、没 id 的不算） */
export function unseenCharacters<T extends SeenCharacter>(characters: T[], seen: CharSeenMap): T[] {
  return characters.filter((c) => c.id != null && !seen.has(c.id))
}
