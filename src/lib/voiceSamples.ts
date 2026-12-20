/**
 * 角色语气样本（第 10 批 E-3）。
 *
 * 从已写正文里挑「这个人最近说过的两句」，贴在「写到的人」卡里。
 * 只做能对得上的事：同一句里既有引号台词、又出现这个名字（或上一句出现名字，
 * 这是中文里「张三冷笑一声。'……'」的常见写法）。对不上就不给，不猜。
 */

const QUOTE = /[「『“"]([^」』”"]+)[」』”"]/g
const TAIL = /[。！？!?…；;\n]/

interface Unit {
  text: string
  start: number
}

const OPEN_Q = '「『“"'
const CLOSE_Q = '」』”"'

/**
 * 按句切，带上起始偏移。**引号里的句号不算句末** ——
 * 否则「我不去。」会被切成两半，台词和名字就分家了。
 */
function units(text: string): Unit[] {
  const out: Unit[] = []
  let start = 0
  let inQ = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (OPEN_Q.includes(ch) && !inQ) inQ = true
    else if (CLOSE_Q.includes(ch) && inQ) inQ = false
    else if (!inQ && TAIL.test(ch)) {
      const t = text.slice(start, i + 1).trim()
      if (t) out.push({ text: t, start })
      start = i + 1
    }
  }
  const rest = text.slice(start).trim()
  if (rest) out.push({ text: rest, start })
  return out
}

/**
 * 取这个人最近说过的 `limit` 句台词（按正文顺序，末尾的优先）。
 * name 太短（1 个字）时容易误配，直接返回空，让界面显示「还没抓到他说话」。
 */
export function voiceSamples(content: string, name: string, limit = 2): string[] {
  const n = (name ?? '').trim()
  if (n.length < 2 || !content) return []
  const list = units(content)
  const got: string[] = []
  for (let i = 0; i < list.length; i++) {
    const u = list[i]
    QUOTE.lastIndex = 0
    const m = QUOTE.exec(u.text)
    if (!m) continue
    const inThis = u.text.includes(n)
    const inPrev = i > 0 && list[i - 1].text.includes(n)
    if (!inThis && !inPrev) continue
    // 同一句里可能有多段台词，只要跟名字同一句的那些
    let all: string[] = u.text.match(QUOTE) ?? []
    if (all.length > 1 && !inThis) all = all.slice(0, 1)
    for (const raw of all) {
      const inner = raw.slice(1, -1).trim()
      if (inner.length >= 2 && !got.includes(inner)) got.push(inner)
    }
  }
  return got.slice(-limit)
}
