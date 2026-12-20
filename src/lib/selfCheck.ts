/**
 * 章末自检 5 项（第 10 批 E-4）。
 *
 * 只用机器真能算的东西：段长、句式计数、引号占比、结尾字符。
 * 不去猜"钩子兑现得好不好"——那件事只有作者自己知道，猜错一次就没人再信这张表。
 * 每一项都给「过 / 提示 + 一句理由 + 位置」，位置能点回正文。
 */
import { countWords } from './rules'

export type SelfCheckStatus = 'ok' | 'warn' | 'manual'

export interface SelfCheckItem {
  key: 'expo' | 'passive' | 'ending' | 'dialog' | 'hook'
  label: string
  status: SelfCheckStatus
  text: string
  evidence?: string
  /** 正文里的字符偏移，点一下能定位过去 */
  at?: number
}

export interface SelfCheckInput {
  content: string
  hookType?: string
  pleasureType?: string
  prevContent?: string
}

const FULL_LONG = 300
const PASSIVE = /被(打|抓|押|救|审|逼|威胁|羞辱|踩|坑|堵|围|追|绑|关|罚|撤|夺|抢|骗)/g
const QUOTE = /[「『“"][^」』”"]*[」』”"]/g
const TAIL_TROPE = /一切.{0,4}才.{0,4}开始|才刚刚开始|这才开始/
/** 章末留扣的「未完成信号」：问句、省略、转折、引号台词、破折号 */
const OPEN_SIGN = /[？?…]|却|但|忽然|突然|然而|——|「|“/

/** 去掉引号里的台词，只算叙述说明的字数 */
function narrativeWords(para: string): number {
  return countWords(para.replace(QUOTE, ''))
}

function paragraphs(text: string): { text: string; start: number }[] {
  const out: { text: string; start: number }[] = []
  let pos = 0
  for (const raw of text.split('\n')) {
    const t = raw.trim()
    if (t) out.push({ text: t, start: pos + raw.indexOf(t) })
    pos += raw.length + 1
  }
  return out
}

export function chapterSelfCheck(input: SelfCheckInput): SelfCheckItem[] {
  const body = input.content
  const text = body.trim()
  /* at 是「正文里的字符偏移」，要加上 trim 掉的前导空白——差几个字就等于没定位 */
  const base = Math.max(0, body.indexOf(text))
  const items: SelfCheckItem[] = []

  if (!text) {
    return [
      { key: 'expo', label: '说明文长度', status: 'manual', text: '这一章还没有正文' },
      { key: 'passive', label: '连续被动', status: 'manual', text: '这一章还没有正文' },
      { key: 'dialog', label: '对话比', status: 'manual', text: '这一章还没有正文' },
      { key: 'hook', label: '章末留扣', status: 'manual', text: '这一章还没有正文' },
      { key: 'ending', label: '章末套话', status: 'manual', text: '这一章还没有正文' },
    ]
  }

  /* 1. 说明文长度：去掉台词后仍超过 300 字的段落 */
  /* 最长的那一段：哪怕没过线也留个位置 —— 五行都点得动，才不是「有的能点有的不能」 */
  const longest = paragraphs(body)
    .map((p) => ({ ...p, n: narrativeWords(p.text) }))
    .sort((a, b) => b.n - a.n)[0]
  const long = paragraphs(body)
    .map((p) => ({ ...p, n: narrativeWords(p.text) }))
    .filter((p) => p.n >= FULL_LONG)
    .sort((a, b) => b.n - a.n)
  items.push(
    long.length
      ? {
          key: 'expo',
          label: '说明文长度',
          status: 'warn',
          text: `${long.length} 段说明超过 ${FULL_LONG} 字`,
          evidence: `最长 ${long[0].n} 字：${long[0].text.slice(0, 16)}…`,
          at: long[0].start,
        }
      : {
          key: 'expo',
          label: '说明文长度',
          status: 'ok',
          text: `没有超过 ${FULL_LONG} 字的纯说明段`,
          evidence: '按段落去掉台词后计字',
          at: longest?.start,
        },
  )

  /* 2. 连续被动：本章与上一章都 ≥3 处「被 + 动词」 */
  const firstPassive = text.search(PASSIVE)
  const now = (text.match(PASSIVE) ?? []).length
  const prev = (input.prevContent ?? '').match(PASSIVE)?.length ?? 0
  items.push(
    now === 0
      ? {
          key: 'passive',
          label: '连续被动',
          status: 'ok',
          text: '本章没抓到「被……」句式',
          at: base,
        }
      : now >= 3 && prev >= 3
        ? {
            key: 'passive',
            label: '连续被动',
            status: 'warn',
            text: '连续两章主角都在挨打',
            evidence: `本章 ${now} 处、上一章 ${prev} 处`,
            at: base + firstPassive,
          }
        : {
            key: 'passive',
            label: '连续被动',
            status: 'ok',
            text: now >= 5 ? '本章被动句偏多，但上一章没连着' : '被动句不多',
            evidence: `本章 ${now} 处、上一章 ${prev} 处（两章都 ≥3 才提示）`,
            at: base + firstPassive,
          },
  )

  /* 3. 对话比：引号里的字占全文的比例。太低=通篇叙述，太高=没有画面 */
  const firstQuote = (text.match(QUOTE) ?? [])[0]
  const firstQuoteAt = firstQuote ? text.indexOf(firstQuote) : -1
  const quoted = (text.match(QUOTE) ?? []).join('')
  const total = countWords(text)
  const ratio = total ? countWords(quoted) / total : 0
  const pct = Math.round(ratio * 100)
  items.push(
    ratio < 0.15
      ? {
          key: 'dialog',
          label: '对话比',
          status: 'warn',
          text: `台词只占 ${pct}%，整章偏叙述`,
          evidence: '平台读者的耐心常在「连着三段没人说话」这里断',
          at: firstQuoteAt >= 0 ? base + firstQuoteAt : base,
        }
      : ratio > 0.65
        ? {
            key: 'dialog',
            label: '对话比',
            status: 'warn',
            text: `台词占 ${pct}%，几乎没有画面`,
            evidence: '对白多到这一步，场景与动作会缺位',
            at: firstQuoteAt >= 0 ? base + firstQuoteAt : base,
          }
        : {
            key: 'dialog',
            label: '对话比',
            status: 'ok',
            text: `台词占 ${pct}%，在 15%–65% 之间`,
            at: firstQuoteAt >= 0 ? base + firstQuoteAt : base,
          },
  )

  /* 4. 章末留扣：最后 120 字里有没有「未完成信号」。
     这是机算近似：留了扣不等于扣得好，但一个字都不留，读者一定不追。 */
  const tailStart = Math.max(0, text.length - 120)
  const tail = text.slice(tailStart)
  const planted = !!input.hookType
  if (OPEN_SIGN.test(tail)) {
    items.push({
      key: 'hook',
      label: '章末留扣',
      status: 'ok',
      text: planted ? `章末有未完成信号（本章钩子：${input.hookType}）` : '章末有未完成信号',
      evidence: `末句：…${tail.slice(-18)}`,
      at: base + tailStart,
    })
  } else {
    items.push({
      key: 'hook',
      label: '章末留扣',
      status: 'warn',
      text: planted ? `本章钩子写的是「${input.hookType}」，但章末收得很满` : '章末收得很满，没留扣',
      evidence: `末句：…${tail.slice(-18)}`,
      at: base + tailStart,
    })
  }

  /* 5. 章末套话：最常见的那几句 */
  const trope = tail.match(TAIL_TROPE)
  items.push(
    trope
      ? {
          key: 'ending',
          label: '章末套话',
          status: 'warn',
          text: `章末用了「${trope[0]}」式收尾`,
          evidence: `结尾：${tail.slice(-24)}`,
          at: base + tailStart,
        }
      : {
          key: 'ending',
          label: '章末套话',
          status: 'ok',
          text: '章末没有套话式收尾',
          at: base + tailStart,
        },
  )

  return items
}

/** 几项提示（warn）—— 徽标上那个数字 */
export function warnCount(items: SelfCheckItem[]): number {
  return items.filter((i) => i.status === 'warn').length
}
