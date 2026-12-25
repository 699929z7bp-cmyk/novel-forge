/**
 * 设定库搜索：多词、排除、按字段（U-批次六 #1）。
 *
 * 原先是 `textOf(r).includes(q)` —— 单个字符串。作者真正会打的是
 * 「青云 -剑」「类型:地名」「势力 卷:1」，一次都无法表达。这层把它拆成条款：
 *
 *   空格分隔 = 同时满足（AND）
 *   `-词`    = 不含这个词
 *   `字段:值` = 只在这个字段里找（字段写中文标签或 key 都认，认不出就当普通词）
 *
 * 保持纯函数：页面只管把「整行文本 / 某字段文本」传进来，判断逻辑都在这里，能单测。
 */

export interface QueryField {
  key: string
  label: string
}

export interface Clause {
  neg: boolean
  /** word = 整行任意位置；field = 只看指定字段；empty = 这一格还空着 */
  kind: 'word' | 'field' | 'empty'
  /** field 条款才有 */
  key?: string
  /** 已转小写，比较时两边都小写 */
  value: string
}

const SPLIT = /[\s\u3000]+/

/** 「类型:地名」「类型：地名」都认；值里带冒号也没关系，只切第一个 */
const COLON = /[:：]/

export function parseQuery(raw: string, fields: readonly QueryField[] = []): Clause[] {
  const out: Clause[] = []
  for (const token of raw.split(SPLIT)) {
    if (!token) continue
    const neg = token.length > 1 && token.startsWith('-')
    const body = neg ? token.slice(1) : token
    if (!body) continue
    const m = body.match(COLON)
    if (m && m.index != null && m.index > 0 && m.index < body.length - 1) {
      const left = body.slice(0, m.index).trim()
      const right = body.slice(m.index + 1).trim()
      // 「空:定义」= 这一格还没填。长篇最常问的就是「哪几条还没写定义」，
      // 用 -词 拼不出来（空字段不含任何词，正反都对）
      if (left === '空' && right) {
        const f2 = fields.find((f) => f.label === right || f.key === right)
        if (f2) {
          out.push({ neg, kind: 'empty', key: f2.key, value: '' })
          continue
        }
      }
      const field = fields.find((f) => f.label === left || f.key === left)
      if (field && right) {
        out.push({ neg, kind: 'field', key: field.key, value: right.toLowerCase() })
        continue
      }
    }
    out.push({ neg, kind: 'word', value: body.toLowerCase() })
  }
  return out
}

/**
 * `getText()` 给整行文本（小写）；`getText(key)` 给某一字段的文本（小写）。
 */
export function matchClauses(getText: (key?: string) => string, clauses: readonly Clause[]): boolean {
  for (const c of clauses) {
    const text = c.kind === 'field' || c.kind === 'empty' ? getText(c.key) : getText()
    const hit = c.kind === 'empty' ? text.trim() === '' : text.includes(c.value)
    if (c.neg ? hit : !hit) return false
  }
  return true
}

/**
 * 该给高亮组件传哪个词。
 *
 * `<Highlight>` 只认一个词；多词搜索时用最后一个正词更符合直觉
 * （边打边收窄，最近输入的那个词就是要看的那个）。全是排除词时不高亮。
 */
export function highlightOf(clauses: readonly Clause[]): string {
  for (let i = clauses.length - 1; i >= 0; i--) {
    const c = clauses[i]
    if (!c.neg && c.value) return c.value
  }
  return ''
}

/** 搜索框旁边的提示（空态里用一句说清语法，不写说明书） */
export const QUERY_HINT = '空格=同时满足，-词=排除，字段:值=只在这个字段里找，空:字段=这一格还空着'
