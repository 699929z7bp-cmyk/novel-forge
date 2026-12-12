/**
 * 内容合规自查：选题/简介阶段的「提前一眼」。
 *
 * 它不是审查，也不该假装是 —— 词表只能覆盖公开的常见红线，
 * 真正的判定在平台审核。这里做的是「写之前先知道风险在哪」，
 * 命中不等于违规，只提示「为什么可能被卡、怎么改更稳」。
 */
export type RiskLevel = 'high' | 'medium' | 'low'

export interface RiskTerm {
  term: string
  category: string
  level: RiskLevel
  advice: string
}

export const RISK_TERMS: RiskTerm[] = [
  // 题材与价值导向
  { term: '自杀', category: '价值导向', level: 'high', advice: '涉及自伤细节容易被判诱导，改成「心理危机」并给求助出口' },
  { term: '复仇杀人', category: '暴力', level: 'high', advice: '保留冲突，去掉具体手法与血腥过程' },
  { term: '灭门', category: '暴力', level: 'high', advice: '改成「家道中落 / 被夺走一切」，别写屠杀过程' },
  { term: '毒品', category: '违法', level: 'high', advice: '制毒、吸毒细节一律不写，可改成「违禁药」并强调后果' },
  { term: '赌博', category: '违法', level: 'medium', advice: '不写操作手法与赢钱爽感，改成「被设局」' },
  { term: '诈骗教程', category: '违法', level: 'high', advice: '骗术步骤不写全，重点放在受害者如何识破' },
  // 宗教与民俗
  { term: '活佛', category: '宗教', level: 'high', advice: '宗教称谓与仪式要谨慎，改成虚构教派与自造词汇' },
  { term: '法轮', category: '宗教', level: 'high', advice: '避开该词及其变体，改用完全自造的设定名' },
  { term: '转世灵童', category: '宗教', level: 'high', advice: '涉藏传佛教认定制度，建议整体换设定' },
  { term: '符咒驱邪', category: '民俗', level: 'low', advice: '民俗元素可写，但别把它写成「真实可操作的仪式」' },
  { term: '风水改命', category: '民俗', level: 'low', advice: '写成世界观设定没问题，别给现实操作步骤' },
  // 灵异与恐怖
  { term: '真实凶宅', category: '灵异', level: 'medium', advice: '别指向现实地址与真实事件，改成虚构地名' },
  { term: '殡仪馆', category: '灵异', level: 'low', advice: '场景可用，避免猎奇细节与不尊重逝者的描写' },
  { term: '分尸', category: '血腥', level: 'high', advice: '直接删掉过程描写，用「现场很乱」带过' },
  // 版权与同人
  { term: '同人', category: '版权', level: 'medium', advice: '同人商用风险高：角色名、世界观、专有名词都不能照搬' },
  { term: '原著改编', category: '版权', level: 'medium', advice: '未获授权不要续写他人作品；改编需书面授权' },
  { term: '真实人物', category: '人格权', level: 'medium', advice: '影射真实人物要改名改身份，避免可识别的私生活描写' },
  { term: '真实案件', category: '人格权', level: 'medium', advice: '改编真实案件要模糊时间地点与受害者信息' },
  // 未成年与擦边
  { term: '未成年', category: '未成年保护', level: 'high', advice: '涉及未成年人的亲密描写绝对不能写，连暗示都不要' },
  { term: '校园恋爱', category: '未成年保护', level: 'medium', advice: '把角色年龄明确写到成年，或改成毕业后重逢' },
  { term: '擦边', category: '内容尺度', level: 'medium', advice: '平台对暗示性描写同样敏感，靠情绪与留白，不靠身体细节' },
]

export interface Hit {
  term: string
  category: string
  level: RiskLevel
  advice: string
  /** 命中的原文片段，前后各截一点，方便定位 */
  excerpt: string
}

const LEVEL_CN: Record<RiskLevel, string> = { high: '高', medium: '中', low: '低' }

export function levelText(level: RiskLevel): string {
  return LEVEL_CN[level]
}

/**
 * 扫一段文本。同一个词只报一次（多处命中取第一处），
 * 并按风险从高到低排 —— 人只看前三条。
 */
export function scan(text: string, terms: RiskTerm[] = RISK_TERMS): Hit[] {
  const src = text.replace(/\s+/g, ' ')
  if (!src.trim()) return []
  const hits: Hit[] = []
  const seen = new Set<string>()
  for (const t of terms) {
    if (seen.has(t.term)) continue
    const at = src.indexOf(t.term)
    if (at < 0) continue
    seen.add(t.term)
    const from = Math.max(0, at - 12)
    const to = Math.min(src.length, at + t.term.length + 12)
    hits.push({
      term: t.term,
      category: t.category,
      level: t.level,
      advice: t.advice,
      excerpt: (from > 0 ? '…' : '') + src.slice(from, to).trim() + (to < src.length ? '…' : ''),
    })
  }
  const order: Record<RiskLevel, number> = { high: 0, medium: 1, low: 2 }
  return hits.sort((a, b) => order[a.level] - order[b.level] || a.term.localeCompare(b.term))
}

/** 一句话结论，给页面顶部的徽标用 */
export function verdict(hits: Hit[]): { level: RiskLevel | 'none'; text: string } {
  if (!hits.length) return { level: 'none', text: '没命中已知风险词' }
  const top = hits[0].level
  const high = hits.filter((h) => h.level === 'high').length
  if (high) return { level: 'high', text: `${high} 处高风险，发布前必须改` }
  const mid = hits.filter((h) => h.level === 'medium').length
  if (mid) return { level: 'medium', text: `${mid} 处中风险，建议改一改再上` }
  return { level: top, text: '只有低风险提示，自己把握尺度' }
}