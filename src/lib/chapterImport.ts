import type { CharacterRow, ID } from '../db/types'
import { HOOK_TYPES, PLEASURE_TYPES } from './options'
import { safeWordTarget } from './chapterSanitize'

/** 导入策略：追加末尾 / 覆盖现有章 / 按标题去重 */
export type ImportMode = 'append' | 'replace' | 'dedupe'

export interface ImportRow {
  title: string
  goal: string
  conflict: string
  hookType: string
  pleasureType: string
  characterIds: ID[]
  unmatchedNames: string[]
  wordTarget: number
  /** 行内提示：空标题、非法枚举、人物未匹配等，导入前可见 */
  issues: string[]
  raw: string
}

/** 分隔符容错：Tab、半角 |、全角 ｜、丨，多个连续分隔符按一个处理 */
const SPLIT = /[\t|｜丨]/
/** 人物列内部分隔：逗号 / 顿号 / 斜杠 / 分号 */
const NAME_SPLIT = /[,，、/；;]/

const isHook = (v: string) => (HOOK_TYPES as readonly string[]).includes(v)
const isPleasure = (v: string) => (PLEASURE_TYPES as readonly string[]).includes(v)

/**
 * 引号感知的字段切分：双引号内的分隔符不当列界，"" 表示一个字面引号。
 * 没加引号的自由文本仍可能含 |，列数超过 7 时把中间多余的列并回「核心冲突」
 * （最常含分隔符的字段），并标记 overflow 让行内提示可见 —— 不再静默串行。
 */
function splitFields(line: string): { fields: string[]; overflow: boolean } {
  const out: string[] = []
  let cur = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"'
        i++
      } else {
        quoted = !quoted
      }
      continue
    }
    if (!quoted && SPLIT.test(ch)) {
      out.push(cur.trim())
      cur = ''
      continue
    }
    cur += ch
  }
  out.push(cur.trim())
  const TAIL = 4 // 钩子 / 爽点 / 人物 / 字数四列固定在末尾
  if (out.length > 7) {
    const cut = out.length - TAIL
    out.splice(2, cut - 2, out.slice(2, cut).join(' '))
    return { fields: out, overflow: true }
  }
  return { fields: out, overflow: false }
}

/**
 * 解析粘贴进来的细纲表，不落库。
 * 列：标题 | 本章目标 | 核心冲突 | 钩子类型 | 爽点类型 | 出场人物 | 目标字数。
 * 人物按姓名（含别名）匹配谱系；匹配不上的名字留在 `unmatchedNames` 并行内标注。
 * 钩子 / 爽点不在枚举内不静默丢弃：记入 `issues`，字段置空。
 */
export function parseImportLines(
  text: string,
  characters: CharacterRow[],
  fallbackWordTarget: number,
): ImportRow[] {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

  return lines.map((raw) => {
    const { fields: p, overflow } = splitFields(raw)
    const title = p[0] ?? ''
    const goal = p[1] ?? ''
    const conflict = p[2] ?? ''
    const hookRaw = p[3] ?? ''
    const pleasureRaw = p[4] ?? ''
    const nameCol = p[5] ?? ''
    // 兼容旧格式：没有人物列时，第 6 列若为数字就当目标字数
    const wordRaw = p[6] ?? (Number.isFinite(Number(p[5])) ? p[5] : '')

    const issues: string[] = []
    if (!title) issues.push('标题为空')
    if (overflow) issues.push('列数超过 7：多余的列已并入核心冲突，请核对（文本里的 | 建议用双引号包起来）')

    let hookType = ''
    if (hookRaw) {
      if (isHook(hookRaw)) hookType = hookRaw
      else issues.push(`钩子类型「${hookRaw}」不在可选范围，已置空`)
    }
    let pleasureType = ''
    if (pleasureRaw) {
      if (isPleasure(pleasureRaw)) pleasureType = pleasureRaw
      else issues.push(`爽点类型「${pleasureRaw}」不在可选范围，已置空`)
    }

    const names = nameCol.split(NAME_SPLIT).map((s) => s.trim()).filter(Boolean)
    const characterIds: ID[] = []
    const unmatchedNames: string[] = []
    for (const name of names) {
      const hit = characters.find((c) => c.name === name || (c.aliases ?? []).includes(name))
      if (hit?.id != null) characterIds.push(hit.id)
      else unmatchedNames.push(name)
    }
    if (unmatchedNames.length) issues.push(`人物「${unmatchedNames.join('、')}」未匹配到谱系`)

    const wordTarget = safeWordTarget(wordRaw, fallbackWordTarget)

    return {
      title,
      goal,
      conflict,
      hookType,
      pleasureType,
      characterIds,
      unmatchedNames,
      wordTarget,
      issues,
      raw,
    }
  })
}
