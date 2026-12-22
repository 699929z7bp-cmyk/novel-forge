/**
 * 从正文反推人物（B10 / C-P1-8）。
 *
 * 设定页第 11 批已经能反推「名词」，同一套扫描到人物这儿没有入口 ——
 * 而 30 人以上的书最高频的痛，恰恰是「正文里冒出来一个没登记的名字」。
 *
 * 三条边界：
 *   1. 只出**候选**：本文件不读库、不写库、不发请求；调用方拿列表让人勾选；
 *   2. 名字必须来自正文原文，注释带它是从哪一句里捞出来的（和 settingReverse 一个口径）；
 *   3. 抽不稳的不给 —— 一个人名进档案表，作者就得替他写三件套，宁缺勿滥。
 *
 * 三条证据（任一命中即候选，命中几条只影响列表上那枚小标）：
 *   - 称谓：「周岚师兄」「沈砚前辈」—— 姓氏开头 + 称谓后缀，最稳；
 *   - 动作：「周岚说」「顾长风抬手」—— 姓氏开头 + 动作词，人名作主语的强证据；
 *   - 引号：「『白七』」—— 作者自己标了这是个名字。
 *
 * 姓氏表与称谓/动作词表都是数据，`tests/characterReverse.test.ts` 对着它们钉口径。
 */

/** 单姓：常见 100 个（不追求全，追求「不会把普通词当人」） */
export const SURNAMES = new Set(
  [
    '王', '李', '张', '刘', '陈', '杨', '黄', '赵', '吴', '周', '徐', '孙', '马', '朱', '胡', '郭',
    '何', '高', '林', '罗', '郑', '梁', '谢', '宋', '唐', '许', '韩', '冯', '邓', '曹', '彭', '曾',
    '肖', '田', '董', '袁', '潘', '于', '蒋', '蔡', '余', '杜', '叶', '程', '苏', '魏', '吕', '丁',
    '任', '沈', '姚', '卢', '姜', '崔', '钟', '谭', '陆', '汪', '范', '金', '石', '廖', '贾', '夏',
    '韦', '傅', '方', '白', '邹', '孟', '熊', '秦', '邱', '江', '尹', '薛', '段', '雷', '侯', '龙',
    '史', '陶', '黎', '贺', '顾', '毛', '郝', '龚', '邵', '万', '钱', '严', '武', '戴', '莫', '孔',
    '向', '汤', '常', '温', '康', '施', '文', '牛', '樊', '葛', '邢', '安', '齐', '易', '乔', '伍',
  ],
)

/** 复姓：命中就直接吃掉两个字的姓 */
export const COMPOUND_SURNAMES = [
  '欧阳', '司马', '慕容', '上官', '诸葛', '东方', '皇甫', '尉迟', '长孙', '宇文', '夏侯', '令狐',
  '独孤', '南宫', '西门', '公孙', '轩辕', '端木', '百里', '呼延', '赫连', '拓跋', '耶律', '完颜',
]

/** 称谓后缀：长后缀优先（「掌门」不被「门」抢，这里只做整词判断所以按长度倒序匹配） */
export const TITLES = [
  '前辈', '师兄', '师姐', '师弟', '师妹', '长老', '掌门', '宗主', '师父', '师尊', '大人', '公子',
  '姑娘', '城主', '掌柜', '真人', '道人', '先生', '夫人', '小姐', '将军', '阁下',
].sort((a, b) => b.length - a.length)

/** 动作词：人名后面紧跟这些，基本就是「他做了某事」 */
export const ACTIONS = [
  '点了点头', '皱了皱眉', '推门', '转身', '起身', '低头', '抬头', '抬手', '沉声', '低声', '冷哼', '开口',
  '点头', '摇头', '皱眉', '叹气', '说', '道', '问', '答', '笑', '看', '望', '走', '站', '坐', '握', '拎',
].sort((a, b) => b.length - a.length)

/** 这些词天天出现，但不是人 */
const STOP = new Set([
  '陈年', '白纸', '白日', '白天', '黄金', '黄土', '高兴', '高手', '高明', '江南', '江北', '江山',
  '江湖', '方才', '方向', '方法', '文中', '文章', '安全', '安静', '常事', '常年', '温柔', '温度',
  '石头', '石阶', '金龙', '金光', '龙套', '马车', '马上', '周围', '周身', '于是', '余下', '余晖',
  '叶子', '叶片', '苏醒', '苏醒', '程度', '程序', '夏天', '夏日', '毛病', '毛发', '钱包', '严肃',
  '武力', '戴上', '莫名', '孔子', '向来', '汤药', '康健', '施工', '文书', '牛肉', '葛藤', '安排',
  '齐全', '易于', '乔木', '伍长', '丁点', '任职', '任务', '卢布', '姜汤', '崔嵬', '钟声', '谭家',
])

/** 名字第二个字不该是这些（「王的」「李了」这种是切错了） */
const BAD_SECOND = new Set([...'的了是在和与也都就很不一二三们个些点天日年月里外上下'])

export type CharEvidence = 'title' | 'action' | 'quote'

export const EVIDENCE_LABEL: Record<CharEvidence, string> = {
  title: '姓氏 + 称谓',
  action: '姓氏 + 动作',
  quote: '引号里的名字',
}

export interface CharacterReverseChapter {
  index: number
  content?: string | null
}

export interface CharacterCandidate {
  /** 正文里的原词（只到名字，不含「师兄」这类后缀） */
  name: string
  /** 全书出现次数 */
  count: number
  /** 第一次出现的章号（从 1 起） */
  firstIndex: number
  /** 依据句：第一次出现所在的那一句，截到 60 字 */
  quote: string
  /** 命中的证据种类（多条只记最稳的那条：称谓 > 引号 > 动作） */
  evidence: CharEvidence
}

export interface CharacterReverseOptions {
  /** 至少出现几次才算候选（默认 2：人物往往只在两章里露面） */
  minCount?: number
  /** 最多给多少条（默认 20） */
  limit?: number
  /** 已知的名字（人物正名+别名、名词、势力、金手指）：这些不再提 */
  known?: string[]
}

const CN = /^[\u4e00-\u9fa5]+$/

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** 这个 token 像不像一个人的名字（只看形状，不看上下文） */
export function looksLikePerson(token: string): boolean {
  if (token.length < 2 || token.length > 4) return false
  if (!CN.test(token)) return false
  if (STOP.has(token)) return false
  // 「周岚师兄」这种是名字 + 称谓粘在一起了，不是一个人名（动作词前面常会切出这种 4 字块）
  if (TITLES.some((t) => token.endsWith(t))) return false
  const compound = COMPOUND_SURNAMES.find((s) => token.startsWith(s))
  if (compound) return token.length > compound.length
  if (!SURNAMES.has(token[0])) return false
  return !BAD_SECOND.has(token[1])
}

/** 取第一次出现所在的那一句（按中文标点切），截到 60 字 */
function quoteOf(text: string, name: string): string {
  const at = text.indexOf(name)
  if (at < 0) return ''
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

/** 三条证据的正则：都只抓「可能的名字」，不做判断 */
const TITLE_RE = new RegExp(`([\\u4e00-\\u9fa5]{2,4})(?:${TITLES.map(escapeRe).join('|')})`, 'g')
const ACTION_RE = new RegExp(`([\\u4e00-\\u9fa5]{2,4})(?:${ACTIONS.map(escapeRe).join('|')})`, 'g')
const QUOTED_RE = /[「『“"]([\u4e00-\u9fa5]{2,4})[」』”"]/g

const RANK: Record<CharEvidence, number> = { title: 3, quote: 2, action: 1 }

/**
 * 从正文里反推「疑似人物」。
 *
 * 只扫一遍正文：先收候选（三条证据），再数次数 / 记首现 / 记依据句，最后剔掉已知名字。
 */
export function extractCharacterCandidates(
  chapters: CharacterReverseChapter[],
  opts: CharacterReverseOptions = {},
): CharacterCandidate[] {
  const minCount = opts.minCount ?? 2
  const limit = opts.limit ?? 20
  const known = (opts.known ?? []).map((s) => s.trim()).filter(Boolean)
  const list = [...chapters].sort((a, b) => a.index - b.index)

  const hit = new Map<string, CharEvidence>()
  for (const ch of list) {
    const text = ch.content ?? ''
    if (!text) continue
    const mark = (raw: string, ev: CharEvidence) => {
      // 4 字窗口里真正的名字可能是后 2–3 字（「只见周岚说」）：逐段收缩试一遍
      const tries = [raw]
      if (raw.length === 4) tries.push(raw.slice(1), raw.slice(2))
      if (raw.length === 3) tries.push(raw.slice(1))
      for (const t of tries) {
        if (!looksLikePerson(t)) continue
        const cur = hit.get(t)
        if (!cur || RANK[ev] > RANK[cur]) hit.set(t, ev)
        return
      }
    }
    for (const m of text.matchAll(TITLE_RE)) mark(m[1], 'title')
    for (const m of text.matchAll(ACTION_RE)) mark(m[1], 'action')
    for (const m of text.matchAll(QUOTED_RE)) mark(m[1], 'quote')
  }

  const isKnown = (name: string) => known.some((k) => k === name || (k.length > name.length && k.includes(name)))
  const out: CharacterCandidate[] = []
  for (const [name, evidence] of hit) {
    if (isKnown(name)) continue
    let count = 0
    let firstIndex = 0
    let quote = ''
    for (const ch of list) {
      const text = ch.content ?? ''
      if (!text) continue
      let at = text.indexOf(name)
      while (at >= 0) {
        count += 1
        if (!firstIndex) {
          firstIndex = ch.index
          quote = quoteOf(text, name)
        }
        at = text.indexOf(name, at + name.length)
      }
    }
    if (count < minCount) continue
    out.push({ name, count, firstIndex, quote, evidence })
  }

  // 被更长的名字整段盖住的短词不要：「欧阳慕容」在，「欧阳」就不必单列
  const kept = out.filter(
    (c) => !out.some((o) => o !== c && o.name.length > c.name.length && o.name.includes(c.name) && o.count >= c.count),
  )
  kept.sort((a, b) => b.count - a.count || a.firstIndex - b.firstIndex || a.name.localeCompare(b.name))
  return kept.slice(0, limit)
}
