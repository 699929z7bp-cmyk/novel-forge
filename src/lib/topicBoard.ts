/**
 * 选题的「市场证据」层：四环评分 + 扫榜表 + 准入判定。
 *
 * 为什么和 topic.ts 分开：topic.ts 管的是「表单填全了没有」（题材/子类/标签/频道/卖点/篇幅），
 * 是项目行上字段的自检；这里管的是「这个选题能不能成」——四环打分、扫榜观察、避雷识别、
 * 对标解剖，都是项目行放不下的结构。两者不互相替代，选题页左右两栏分别展示。
 *
 * 本文件是纯函数 + 常量，不 import Dexie，可以直接单测。
 * 口径与墨稿桌面版（v1.1.76）保持一致，便于合并时对数：每环 25 分、准入 80 分、
 * 扫榜 ≥3 条、对标 ≥2 本、卖点 ≥15 字、避雷 ≥1 条。
 */

export interface TopicRings {
  topic: number
  selling: number
  competition: number
  compliance: number
}

/** 扫榜表一行：看到一本榜上的书，记它凭什么在榜上 */
export interface TopicScan {
  platform: string
  genre: string
  book: string
  point: string
  hook: string
  pace: string
}

/** 一本书一份：四环分数、扫榜观察、已识别的避雷 */
export interface TopicBoard {
  projectId: number
  rings: TopicRings
  scans: TopicScan[]
  risks: string[]
  updatedAt: number
}

export interface RingDef {
  key: keyof TopicRings
  no: string
  label: string
  hint: string
  /** 25 分是什么样 */
  full: string
}

export const RING_DEFS: RingDef[] = [
  { key: 'topic', no: '01', label: '题材', hint: '赛道在不在风口、天花板够不够', full: '近 30 天同题材 ≥ 3 本在榜且未饱和' },
  { key: 'selling', no: '02', label: '卖点', hint: '一句话能不能让人点开', full: '有可复述的差异点，且能落到前 3 章' },
  { key: 'competition', no: '03', label: '竞争', hint: '对标书强不强、缺口在哪', full: '≥ 2 本对标书解剖完，缺口明确' },
  { key: 'compliance', no: '04', label: '合规', hint: '会不会一上线就被卡', full: '无底线风险、无平台禁区题材' },
]

/** 12 条避雷：勾选即视为「已识别」，不是「已解决」 */
export const RISK_LIST: string[] = [
  '题材已过时',
  '同质化严重',
  '主角无记忆点',
  '开局拖沓',
  '爽点太晚',
  '强敌过早出现',
  '金手指失衡',
  '感情线生硬',
  '设定臃肿难懂',
  '平台不符',
  '开篇劝退',
  '更新必崩',
]

/** 与墨稿桌面版同一套准入线 */
export const ADMIT_SCORE = 80
export const TOPIC_RULE = { scans: 3, benchmarks: 2, selling: 15, risks: 1 }

export function emptyBoard(projectId: number): TopicBoard {
  return {
    projectId,
    rings: { topic: 0, selling: 0, competition: 0, compliance: 0 },
    scans: [],
    risks: [],
    updatedAt: 0,
  }
}

/** 0–25 的整数：滑块拖动、手工输入、旧数据都能安全收敛 */
export function clamp25(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v)
  if (!Number.isFinite(n)) return 0
  return Math.min(25, Math.max(0, Math.round(n)))
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '')

export function ringTotal(r: TopicRings | undefined): number {
  if (!r) return 0
  return clamp25(r.topic) + clamp25(r.selling) + clamp25(r.competition) + clamp25(r.compliance)
}

export function emptyScan(): TopicScan {
  return { platform: '', genre: '', book: '', point: '', hook: '', pace: '' }
}

/** 一条扫榜算不算「记了」：书名必填，其余版块可后补 */
export function scanFilled(s: TopicScan | undefined | null): boolean {
  return !!s && s.book.trim().length > 0
}

export function filledScans(list: TopicScan[] | undefined): number {
  return (list ?? []).filter(scanFilled).length
}

/** 任何来源（DB 旧值 / 导入 / 手工构造）都收敛成完整形状，渲染期不缺字段 */
export function normalizeBoard(raw: unknown, projectId: number): TopicBoard {
  const o = (raw ?? {}) as Record<string, unknown>
  const r = (o.rings ?? {}) as Record<string, unknown>
  const scans = Array.isArray(o.scans) ? o.scans : []
  const risks = Array.isArray(o.risks) ? o.risks : []
  return {
    projectId,
    rings: {
      topic: clamp25(r.topic),
      selling: clamp25(r.selling),
      competition: clamp25(r.competition),
      compliance: clamp25(r.compliance),
    },
    scans: scans.slice(0, 60).map((s) => {
      const x = (s ?? {}) as Record<string, unknown>
      return {
        platform: str(x.platform),
        genre: str(x.genre),
        book: str(x.book),
        point: str(x.point),
        hook: str(x.hook),
        pace: str(x.pace),
      }
    }),
    risks: risks.filter((x): x is string => typeof x === 'string' && RISK_LIST.includes(x)),
    updatedAt: typeof o.updatedAt === 'number' ? o.updatedAt : 0,
  }
}

export interface TopicEvidence {
  /** 对标书解剖完的本数（复用对标页的 benchmarks 表，不重复录入） */
  benchmarkCount: number
  /** 一句话卖点字数（复用项目行 pitch，不重复录入） */
  pitchLen: number
}

export interface GateItem {
  key: 'score' | 'scans' | 'benchmarks' | 'selling' | 'risks'
  ok: boolean
  label: string
}

export interface TopicGate {
  ok: boolean
  done: number
  total: number
  items: GateItem[]
  counts: { score: number; scans: number; benchmarks: number; selling: number; risks: number }
}

/**
 * 唯一准入判定。页面徽章、右栏体检、导出都吃这一份，不许再各写一套。
 * 五项全过才算准入：四环总分 ≥ 80、扫榜 ≥ 3、对标 ≥ 2、卖点 ≥ 15 字、避雷 ≥ 1。
 */
export function topicGate(board: TopicBoard, ev: TopicEvidence): TopicGate {
  const score = ringTotal(board.rings)
  const scans = filledScans(board.scans)
  const benchmarks = Math.max(0, Math.round(ev.benchmarkCount))
  const selling = Math.max(0, Math.round(ev.pitchLen))
  const risks = board.risks.length
  const items: GateItem[] = [
    { key: 'score', ok: score >= ADMIT_SCORE, label: `四环总分 ≥ ${ADMIT_SCORE}（当前 ${score} 分）` },
    { key: 'scans', ok: scans >= TOPIC_RULE.scans, label: `扫榜 ≥ ${TOPIC_RULE.scans} 条（当前 ${scans}）` },
    { key: 'benchmarks', ok: benchmarks >= TOPIC_RULE.benchmarks, label: `对标书 ≥ ${TOPIC_RULE.benchmarks} 本（当前 ${benchmarks}）` },
    { key: 'selling', ok: selling >= TOPIC_RULE.selling, label: `一句话卖点 ≥ ${TOPIC_RULE.selling} 字（当前 ${selling} 字）` },
    { key: 'risks', ok: risks >= TOPIC_RULE.risks, label: `已识别避雷 ≥ ${TOPIC_RULE.risks} 条（当前 ${risks}）` },
  ]
  const done = items.filter((i) => i.ok).length
  return { ok: done === items.length, done, total: items.length, items, counts: { score, scans, benchmarks, selling, risks } }
}

/** 差多少分：给徽章一句话用 */
export function gapToAdmit(score: number): number {
  return Math.max(0, ADMIT_SCORE - Math.min(100, Math.max(0, Math.round(score))))
}

/** 扫榜聚类：按题材聚合，页内「风口」提示直接用 */
export interface ScanCluster {
  genre: string
  count: number
}

export function clusterScans(list: TopicScan[] | undefined): ScanCluster[] {
  const map = new Map<string, number>()
  for (const s of list ?? []) {
    const g = s.genre.trim()
    if (!scanFilled(s) || !g) continue
    map.set(g, (map.get(g) ?? 0) + 1)
  }
  return [...map.entries()].map(([genre, count]) => ({ genre, count })).sort((a, b) => b.count - a.count)
}
