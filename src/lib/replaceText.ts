/**
 * 文内替换的纯文本计算。
 *
 * 单独抽出来是因为这里有三个很容易写错的点，而它们都能用纯函数测：
 * 1. 空词不能当「到处都能匹配」——空串 `indexOf` 会永远返回 0，死循环；
 * 2. 替换串里包含原词（「林轩」→「林轩宇」）时，下一处要从**替换串之后**开始找，
 *    否则会在自己刚写进去的字里再命中一次，一路把词拉长；
 * 3. 计数必须和真正改动的次数一致，作者看到的「共替换 N 处」要是真数。
 */
export interface ReplaceOutcome {
  text: string
  /** 真正替换了几处 */
  count: number
  /** 最后一处替换后的位置（新文本里），用于把光标放到下一个命中前面 */
  lastAt: number
}

/** 全部替换；term 为空时原样返回、count 为 0 */
export function replaceAllIn(text: string, term: string, rep: string): ReplaceOutcome {
  if (!term) return { text, count: 0, lastAt: -1 }
  let out = ''
  let from = 0
  let count = 0
  let lastAt = -1
  for (;;) {
    const at = text.indexOf(term, from)
    if (at < 0) break
    out += text.slice(from, at) + rep
    from = at + term.length
    count += 1
    lastAt = at + rep.length
  }
  if (!count) return { text, count: 0, lastAt: -1 }
  return { text: out + text.slice(from), count, lastAt }
}

/**
 * 只替换从 start 开始的那一处（调用方保证 text.slice(start, start+term.length) === term）。
 * 用于「替换」按钮：一次一处，替换完接着找下一处。
 */
export function replaceAt(text: string, start: number, term: string, rep: string): ReplaceOutcome {
  if (!term || start < 0 || text.slice(start, start + term.length) !== term) {
    return { text, count: 0, lastAt: -1 }
  }
  return {
    text: text.slice(0, start) + rep + text.slice(start + term.length),
    count: 1,
    lastAt: start + rep.length,
  }
}

/** 从 from 开始找下一处（含 from 本身）；找不到返回 -1 */
export function nextHit(text: string, term: string, from: number): number {
  if (!term) return -1
  return text.indexOf(term, Math.max(0, from))
}

/** 只数命中，不改文本：全量扫描时用它，省掉一遍字符串拼接 */
export function countHits(text: string, term: string): number {
  if (!term) return 0
  let n = 0
  let from = 0
  for (;;) {
    const at = text.indexOf(term, from)
    if (at < 0) break
    n += 1
    from = at + term.length
  }
  return n
}
