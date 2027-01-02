/**
 * 五支柱定调：把「这本书怎么写」拆成 5 根支柱、17 个可判定的空位。
 *
 * 与墨稿桌面版（v1.1.76）的真实差别，也是这次移植的关键取舍：
 * 它那里 17 项全是新字段，和「方向 10 字段」各写一遍，作者要把同一件事填两次。
 * 这里 4 项直接派生自方向页已有字段（一句话定位 / 作品类型 / 视角 / 哪里不一样），
 * 只补 13 项真正缺的。百分比全部由字段推导，没有一项是手填的。
 *
 * 纯函数，不 import Dexie，可直接单测。
 */
import type { DirectionProfile } from '../db/types'

export type PillarKey = 'core' | 'audience' | 'narr' | 'emotion' | 'selling'

export interface PillarItemDef {
  /** 新字段键（存 direction.pillars 里），派生项用 from 而不是 key */
  key: string
  label: string
  hint: string
  kind: 'input' | 'textarea' | 'lines'
  /** 派生来源：值取自方向页 / 项目行已有字段，不重复录入 */
  from?: 'oneLine' | 'pov' | 'different' | 'genre'
  /** 派生项在界面上的来源说明 */
  fromLabel?: string
}

export interface PillarDef {
  key: PillarKey
  no: string
  label: string
  hint: string
  items: PillarItemDef[]
}

export const PILLAR_DEFS: PillarDef[] = [
  {
    key: 'core',
    no: '01',
    label: '定调',
    hint: '一句话说清这书写什么、凭什么好看',
    items: [
      { key: 'core.word', label: '定调一句话', hint: '', kind: 'input', from: 'oneLine', fromLabel: '一句话定位' },
      { key: 'core.theme', label: '主题母题', hint: '这本书到底在讲什么（复仇 / 认命 / 不肯认命）', kind: 'input' },
      { key: 'core.type', label: '作品类型', hint: '', kind: 'input', from: 'genre', fromLabel: '大类 + 具体题材' },
      { key: 'core.blurb', label: '一句话简介', hint: '比卖点更长一点，能当作品简介第一句', kind: 'textarea' },
    ],
  },
  {
    key: 'audience',
    no: '02',
    label: '受众',
    hint: '谁在看、肯不肯花钱、在哪个平台看',
    items: [
      { key: 'aud.age', label: '目标年龄', hint: '如 18–24，写区间比写「年轻人」有用', kind: 'input' },
      { key: 'aud.pref', label: '读者偏好', hint: '这批读者最吃哪一口：爽、虐、烧脑、甜', kind: 'input' },
      { key: 'aud.pay', label: '付费意愿', hint: '免费看广告 / 愿意订阅 / 会打赏', kind: 'input' },
      { key: 'aud.platform', label: '主阵地平台', hint: '番茄 / 七猫 / 起点 / 其它，和你选的频道要对得上', kind: 'input' },
    ],
  },
  {
    key: 'narr',
    no: '03',
    label: '叙事',
    hint: '人称、视角、节奏三件事定下来',
    items: [
      { key: 'narr.pov', label: '人称口径', hint: '', kind: 'input', from: 'pov', fromLabel: '视角' },
      { key: 'narr.rule', label: '视角切换规则', hint: '什么时候允许切、切几段、切谁的', kind: 'input' },
      { key: 'narr.rhythm', label: '节奏预设', hint: '如「三章一小爽、十章一大爽」', kind: 'input' },
    ],
  },
  {
    key: 'emotion',
    no: '04',
    label: '情绪',
    hint: '读者该被喂什么情绪，四阶段怎么走',
    items: [
      { key: 'emo.core', label: '情绪内核', hint: '全书最主要的那一种情绪', kind: 'input' },
      { key: 'emo.landing', label: '情绪落点', hint: '读者合上书时应该是什么感觉', kind: 'input' },
      { key: 'emo.climax', label: '高潮阶段情绪', hint: '最容易漏的一条：高潮时读者该爆的是什么', kind: 'input' },
    ],
  },
  {
    key: 'selling',
    no: '05',
    label: '卖点',
    hint: '差异点、证明、能不能复述',
    items: [
      { key: 'sell.list', label: '卖点 ≥ 3 条', hint: '一行一条，至少 3 条', kind: 'lines' },
      { key: 'sell.diff', label: '差异亮点', hint: '', kind: 'input', from: 'different', fromLabel: '哪里不一样' },
      { key: 'sell.proof', label: '差异化证据', hint: '凭什么这么说：榜单空白、读者评论、对标书弱点', kind: 'input' },
    ],
  },
]

/** 所有需要用户新填的键（写回 direction.pillars 时只认这些） */
export const PILLAR_NEW_KEYS: string[] = PILLAR_DEFS.flatMap((p) => p.items.filter((i) => !i.from).map((i) => i.key))

/**
 * 「补充（可选）」：17 个空位里不属于六维、也不参与任何打分的那 7 项。
 * 五支柱那张表已经不显示了，但这几项（母题、受众、平台、节奏）写下来对定调有用，
 * 所以留成一个默认收起的补充区；数据仍然写回 direction.pillars，定调落地检查照旧读它。
 */
const EXTRA_KEYS = ['core.theme', 'core.blurb', 'aud.pref', 'aud.pay', 'aud.platform', 'narr.rule', 'narr.rhythm']
export const PILLAR_EXTRA_FIELDS: { key: string; label: string; hint: string; long?: boolean }[] = PILLAR_DEFS.flatMap((p) =>
  p.items.filter((i) => EXTRA_KEYS.includes(i.key)).map((i) => ({ key: i.key, label: i.label, hint: i.hint, long: i.kind === 'textarea' })),
)

const nonEmpty = (v: string | undefined): boolean => (v ?? '').trim().length > 0

const lineCount = (v: string | undefined): number =>
  (v ?? '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean).length

/** 把方向行 + 项目行合成 17 个空位的当前值；派生项优先取已有字段 */
export function pillarValues(
  dir: Partial<DirectionProfile> | null | undefined,
  project: { genreGroup?: string; subGenres?: string[] } | null | undefined,
): Record<string, string> {
  const saved = (dir?.pillars ?? {}) as Record<string, string>
  const genre = [project?.genreGroup ?? '', ...(project?.subGenres ?? [])].filter(Boolean).join(' · ')
  const derived: Record<string, string> = {
    'core.word': dir?.oneLine ?? '',
    'core.type': genre,
    'narr.pov': dir?.pov ?? '',
    'sell.diff': dir?.different ?? '',
  }
  const out: Record<string, string> = {}
  for (const p of PILLAR_DEFS) {
    for (const item of p.items) {
      out[item.key] = item.from ? derived[item.key] ?? '' : typeof saved[item.key] === 'string' ? saved[item.key] : ''
    }
  }
  return out
}

export interface PillarView {
  key: PillarKey
  no: string
  label: string
  hint: string
  pct: number
  filled: number
  filledOf: number
  missing: string[]
}

/** 五支柱进度：和墨稿桌面版同口径（每项等权、四舍五入取整） */
export function pillarsOf(values: Record<string, string>): PillarView[] {
  return PILLAR_DEFS.map((p) => {
    const flags = p.items.map((i) => (i.kind === 'lines' ? lineCount(values[i.key]) >= 3 : nonEmpty(values[i.key])))
    const filled = flags.filter(Boolean).length
    return {
      key: p.key,
      no: p.no,
      label: p.label,
      hint: p.hint,
      pct: Math.round((filled / flags.length) * 100),
      filled,
      filledOf: flags.length,
      missing: p.items.filter((_, idx) => !flags[idx]).map((i) => i.label),
    }
  })
}

export function overallPct(list: PillarView[]): number {
  if (!list.length) return 0
  return Math.round(list.reduce((a, p) => a + p.pct, 0) / list.length)
}

/** 整体门槛：定调支柱必须齐（4/4），整体 ≥ 60%。与墨稿 60% 门槛一致但更严一格 */
export const PILLAR_GATE_PCT = 60

export interface PillarGate {
  ok: boolean
  pct: number
  reasons: string[]
}

export function pillarGate(list: PillarView[]): PillarGate {
  const pct = overallPct(list)
  const reasons: string[] = []
  const core = list.find((p) => p.key === 'core')
  if (core && core.pct < 100) reasons.push(`定调还缺：${core.missing.join(' / ')}`)
  if (pct < PILLAR_GATE_PCT) {
    const open = list.filter((p) => p.pct < 100).map((p) => `${p.label} ${p.pct}%`)
    reasons.push(`整体 ${pct}%，门槛 ${PILLAR_GATE_PCT}%（${open.join('，')}）`)
  }
  return { ok: reasons.length === 0, pct, reasons }
}

/** 写回用：只产出需要保存的新键，派生项不落库（避免和 oneLine/pov 各存一份） */
export function toPillars(values: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const k of PILLAR_NEW_KEYS) out[k] = values[k] ?? ''
  return out
}
