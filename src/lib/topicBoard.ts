/**
 * 选题的「市场证据」层：四条证据 + 扫榜表 + 避雷识别。
 *
 * 为什么和 topic.ts 分开：topic.ts 管的是「表单填全了没有」（题材/子类/标签/频道/卖点/篇幅），
 * 是项目行上字段的自检；这里管的是「这个选题有没有实据」——扫榜观察、对标解剖、避雷识别，
 * 都是项目行放不下的结构。两者不互相替代，选题页左右两栏分别展示。
 *
 * 口径（2026-12）：不再打分。早先那套「四环各 25 分、总分 80 准入」已经删掉——
 * 让作者给自己打 20 分还是 22 分，得到的是一个看起来精确、实则拍脑袋的数字，
 * 而且它把「有没有做过功课」这件事藏进了一个总分里。现在只认四件能数出来的事：
 * 扫榜 ≥ 3 条、对标 ≥ 2 本、卖点 ≥ PITCH_MIN 字、避雷 ≥ 1 条。
 * `rings` 字段继续读、继续写、继续同步（旧项目里还有值），只是不再参与判定，也不再展示。
 *
 * 本文件是纯函数 + 常量，不 import Dexie，可以直接单测。
 */

import { PITCH_MIN } from './topic'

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

/** 一本书一份：四环旧分数（仅兼容旧数据）、扫榜观察、已识别的避雷 */
export interface TopicBoard {
  projectId: number
  /** 旧的四环分数：不再展示、不再参与准入，只为旧数据与云端同步保留 */
  rings: TopicRings
  scans: TopicScan[]
  risks: string[]
  updatedAt: number
}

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

/** 四条证据的线，与墨稿桌面版同一套口径 */
export const TOPIC_RULE = { scans: 3, benchmarks: 2, selling: PITCH_MIN, risks: 1 }

export function emptyBoard(projectId: number): TopicBoard {
  return {
    projectId,
    rings: { topic: 0, selling: 0, competition: 0, compliance: 0 },
    scans: [],
    risks: [],
    updatedAt: 0,
  }
}

/** 0–25 的整数：旧四环数据的收敛口，脏值不让它进库 */
export function clamp25(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v)
  if (!Number.isFinite(n)) return 0
  return Math.min(25, Math.max(0, Math.round(n)))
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

const str = (v: unknown): string => (typeof v === 'string' ? v : '')

export interface TopicEvidence {
  /** 对标书解剖完的本数（复用对标页的 benchmarks 表，不重复录入） */
  benchmarkCount: number
  /** 一句话卖点字数（复用项目行 pitch，不重复录入） */
  pitchLen: number
}

export interface GateItem {
  key: 'scans' | 'benchmarks' | 'selling' | 'risks'
  ok: boolean
  /** 「扫榜 ≥ 3 条」这种去掉当前值的一半，列表与总览都用它 */
  name: string
  has: number
  need: number
  /** 带当前值的一整句：扫榜 ≥ 3 条（当前 2） */
  label: string
}

export interface TopicGate {
  ok: boolean
  done: number
  total: number
  items: GateItem[]
  counts: { scans: number; benchmarks: number; selling: number; risks: number }
}

/**
 * 唯一准入判定。页面徽章、右栏体检、导出、总览都吃这一份，不许再各写一套。
 * 四件都有据才算过：扫榜 ≥ 3 条、对标 ≥ 2 本、卖点 ≥ 15 字、避雷 ≥ 1 条。
 */
export function topicGate(board: TopicBoard, ev: TopicEvidence): TopicGate {
  const scans = filledScans(board.scans)
  const benchmarks = Math.max(0, Math.round(ev.benchmarkCount))
  const selling = Math.max(0, Math.round(ev.pitchLen))
  const risks = board.risks.length
  const row = (key: GateItem['key'], name: string, has: number, need: number): GateItem => ({
    key,
    ok: has >= need,
    name,
    has,
    need,
    label: `${name}（当前 ${has}）`,
  })
  const items: GateItem[] = [
    row('scans', `扫榜 ≥ ${TOPIC_RULE.scans} 条`, scans, TOPIC_RULE.scans),
    row('benchmarks', `对标书 ≥ ${TOPIC_RULE.benchmarks} 本`, benchmarks, TOPIC_RULE.benchmarks),
    row('selling', `一句话卖点 ≥ ${TOPIC_RULE.selling} 字`, selling, TOPIC_RULE.selling),
    row('risks', `已识别避雷 ≥ ${TOPIC_RULE.risks} 条`, risks, TOPIC_RULE.risks),
  ]
  const done = items.filter((i) => i.ok).length
  return { ok: done === items.length, done, total: items.length, items, counts: { scans, benchmarks, selling, risks } }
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
