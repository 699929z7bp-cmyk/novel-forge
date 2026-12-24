/**
 * 戏份档位（0.1.83）：决定「这个人物要填多少」。
 *
 * 为什么要有独立于「功能位」的第二条轴：
 *   功能位回答「他在故事里干什么」（主角 / 主要对手 / 助力者 / 情感线…），
 *   档位回答「作者要为他花多少笔墨」。
 *   一个助力者可能是全书二号人物，也可能只出场两次——两者现在都用同一张 14 字段的卡：
 *   小配角会被十个空格吓退，主角又会被「必填三项」放过去（弧光、来历根本没人管）。
 *
 * 三档必填 6 / 4 / 3 项，字数大约 800–1,200 / 200–400 / 30–80。
 * 存的是中文原值（和 role 同一种存法），导出、筛选、看库都直接可读，不用映射表。
 */
import type { CharacterRow } from '../db/types'

export type CharTier = '主角' | '配角' | '小配角'

export const CHAR_TIERS: readonly CharTier[] = ['主角', '配角', '小配角']

export interface TierDef {
  key: CharTier
  /** 这一档是什么人，写在档位卡上，别用「T1/T2」这种行话 */
  who: string
  /** 必填：缺一个就保存不了 */
  must: string[]
  /** 建议：可跳过，但档案区会一直提示「还差几项」 */
  should: string[]
  /** 选填：默认收进「更多字段」，想填也能填 */
  may: string[]
  /** 心理准备：这一档大概写多少字 */
  words: string
}

export const TIER_DEFS: Record<CharTier, TierDef> = {
  主角: {
    key: '主角',
    who: '全书视角落在他身上。他的「想要」和「阻碍」就是主线的推力，弧光是全书的走向。',
    must: ['name', 'role', 'want', 'obstacle', 'relationCurve', 'arc'],
    should: ['background', 'personality', 'faction', 'firstChapter', 'appearance', 'aliases'],
    may: ['catchphrase', 'keepsake'],
    words: '约 800–1,200 字',
  },
  配角: {
    key: '配角',
    who: '撑起一条支线、陪主角走一段的人：对手、助力者、情感线。要有自己的目的，不必有完整弧光。',
    must: ['name', 'role', 'want', 'obstacle'],
    should: ['relationCurve', 'personality', 'background', 'faction', 'firstChapter'],
    may: ['appearance', 'aliases', 'catchphrase', 'keepsake', 'arc'],
    words: '约 200–400 字',
  },
  小配角: {
    key: '小配角',
    who: '出场一到两次、推一下剧情就走的人（报信的、收尸的、拦路的）。一句话立住就够了。',
    must: ['name', 'role', 'personality'],
    should: ['faction', 'firstChapter', 'appearance'],
    may: ['want', 'obstacle', 'relationCurve', 'background', 'arc', 'aliases', 'catchphrase', 'keepsake'],
    words: '约 30–80 字',
  },
}

export function isTier(v: unknown): v is CharTier {
  return typeof v === 'string' && (CHAR_TIERS as readonly string[]).includes(v)
}

/**
 * 老数据没有 tier：按功能位推断。
 * 宁可整屋人都算「配角」，也不要把没标档的人默认成小配角——
 * 后者会让体检分数一夜之间「看起来都填完了」，比不推断更糟。
 */
export function inferTier(row: { role?: string | null; tier?: string | null }): CharTier {
  if (isTier(row.tier)) return row.tier
  if (String(row.role ?? '').trim() === '主角') return '主角'
  return '配角'
}

export function tierDef(t: CharTier): TierDef {
  return TIER_DEFS[t]
}

/** 这一档在档案区里「先填哪几项」 —— 顺序来自定义里写的数组，不是字段声明顺序 */
export function tierOrderOf(t: CharTier): string[] {
  const d = TIER_DEFS[t]
  return [...d.must, ...d.should, ...d.may]
}

function blank(v: unknown): boolean {
  if (v == null) return true
  if (typeof v === 'string') return v.trim() === ''
  if (Array.isArray(v)) return v.length === 0
  return false
}

/** 必填项里还空着的那几个（返回 key，调用方自己翻成中文标签） */
export function missingMust(row: Record<string, unknown>, t: CharTier): string[] {
  return TIER_DEFS[t].must.filter((k) => blank(row[k]))
}

/** 建议项里还空着的（档案区的「还差几项」用它，不算违规，只算没写完） */
export function missingShould(row: Record<string, unknown>, t: CharTier): string[] {
  return TIER_DEFS[t].should.filter((k) => blank(row[k]))
}

export function tierProgress(row: Record<string, unknown>, t: CharTier): { done: number; total: number } {
  const total = TIER_DEFS[t].must.length
  return { done: total - missingMust(row, t).length, total }
}

/** 一个字都没填的新卡：弹窗里拿它判断「创建」要不要置灰 */
export function isBlankRow(row: Record<string, unknown>): boolean {
  return Object.entries(row).every(([k, v]) => k === 'projectId' || k === 'role' || k === 'tier' || blank(v))
}

/**
 * 档位和功能位打架时给一句话。两者互不隶属，但「主角」是唯一必须一致的：
 * 档位写了主角、功能位没写，配额统计就会漏掉——那是这一页唯一的硬指标。
 */
export function tierConflict(row: { role?: string | null; tier?: string | null }): string | null {
  const t = inferTier(row)
  const role = String(row.role ?? '').trim()
  if (t === '主角' && role !== '主角') {
    return `档位是「主角」，功能位却是「${role || '未选'}」—— 功能位配额会漏掉他，改成「主角」再存。`
  }
  if (role === '主角' && t !== '主角') {
    return `功能位是「主角」，档位却是「${t}」—— 主角的必填项比这档多，确认一下是不是填错了。`
  }
  return null
}

/** 按档位算一条人物的档案厚度，给体检条用 */
export function tierSummary(rows: CharacterRow[]): Array<{ tier: CharTier; count: number; done: number }> {
  return CHAR_TIERS.map((tier) => {
    const picked = rows.filter((r) => inferTier(r) === tier)
    const done = picked.filter((r) => missingMust(r as unknown as Record<string, unknown>, tier).length === 0).length
    return { tier, count: picked.length, done }
  })
}

/**
 * 档位联动提示（0.1.84）：必填齐了以后还有「这一档写了这个、却漏了那个」的搭配问题。
 * 只在内容真的写了才提示，当建议不当校验 —— 作者可以一直不理它。
 */
export function tierNudge(row: Record<string, unknown>, t: CharTier): string | null {
  const has = (k: string) => {
    const v = row[k]
    if (Array.isArray(v)) return v.length > 0
    return String(v ?? '').trim().length > 0
  }
  if (t === '主角' && has('arc') && !has('firstChapter')) {
    return '主角档已经写了弧光，再补一个「计划首次出场章」—— 弧光从第几章开始变，体检才排得出来。'
  }
  if (t === '配角' && has('arc') && !has('relationCurve')) {
    return '写了弧光却没写「与主角的关系变化曲线」—— 配角的关系线比弧光更常用。'
  }
  if (t === '小配角' && has('background') && !has('personality')) {
    return '小配角写了背景小传，却漏了性格 —— 一句性格比一段来历更能在正文里立住他。'
  }
  return null
}
