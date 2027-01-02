/**
 * 选题的「市场证据」层：四条证据 + 扫榜表 + 避雷识别。
 *
 * 为什么和 topic.ts 分开：topic.ts 管的是「表单填全了没有」（题材/具体题材/标签/频道/卖点/篇幅），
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

import { PITCH_MIN, topicStatus } from './topic'
import type { Project } from '../db/types'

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
  /** 已识别的避雷：存 RISK_LIST 的 key（不是文案），见下方 RISK_LIST */
  risks: string[]
  updatedAt: number
}

/**
 * 12 条避雷：勾选即视为「已识别」，不是「已解决」。
 *
 * 存 key 不存文案：文案是给人看的，改一次措辞（「爽点太晚」→「爽点来得太晚」）
 * 就会让所有勾选对不上字、证据从 4/4 掉到 3/4，而作者一个字都没改。
 * 键名跟着勾选走，文案随便改。
 */
export interface RiskItem {
  key: string
  text: string
}

export const RISK_LIST: RiskItem[] = [
  { key: 'stale', text: '题材已过时' },
  { key: 'cliche', text: '同质化严重' },
  { key: 'flat-hero', text: '主角无记忆点' },
  { key: 'slow-open', text: '开局拖沓' },
  { key: 'late-payoff', text: '爽点太晚' },
  { key: 'early-boss', text: '强敌过早出现' },
  { key: 'cheat-unbalanced', text: '金手指失衡' },
  { key: 'forced-romance', text: '感情线生硬' },
  { key: 'lore-heavy', text: '设定臃肿难懂' },
  { key: 'wrong-platform', text: '平台不符' },
  { key: 'chapter1-drop', text: '开篇劝退' },
  { key: 'update-collapse', text: '更新必崩' },
]

/** 全部合法 key：与 RISK_LIST 同源，别在别处再抄一份 */
export const RISK_KEYS: string[] = RISK_LIST.map((r) => r.key)

const RISK_BY_KEY = new Map(RISK_LIST.map((r) => [r.key, r]))
/** 旧版存的是文案：迁移时按文案反查一次，之后不再产生这种值 */
const RISK_BY_TEXT = new Map(RISK_LIST.map((r) => [r.text, r.key]))

/** key → 人话；遇到不认识的 key 原样返回，别让界面出现空白 chip */
export function riskText(key: string): string {
  return RISK_BY_KEY.get(key)?.text ?? key
}

/** 任意来源的一条避雷（新 key / 旧文案 / 脏值）→ 合法 key；认不出就是 null */
export function riskKeyOf(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const s = raw.trim()
  if (!s) return null
  if (RISK_BY_KEY.has(s)) return s
  return RISK_BY_TEXT.get(s) ?? null
}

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
    /* 避雷一律落成 key：旧项目里存的是文案，这里顺手迁一次（去重、剔除认不出的） */
    risks: [...new Set(risks.map(riskKeyOf).filter((x): x is string => !!x))],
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
 * 四件都有据才算过：扫榜 ≥ 3 条、对标 ≥ 2 本、卖点 ≥ PITCH_MIN 字、避雷 ≥ 1 条。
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

/**
 * ① 到底做完了没有：表单（topic.ts）+ 市场证据（本文件），一个总数。
 *
 * 为什么要合并：以前页面上有两套话——右栏「7 项都过了」、总览「证据 2/4」、
 * 项目库看 level==='ready' 就把书推去②，同一本书三种结论。作者只想知道
 * 「① 还剩几件事」。这里给出唯一答案：表单 7 + 证据 4 = 11；
 * 两层各自的原数仍然保留在 form / gate 里，供「表单 7/7 · 证据 2/4」这种细说使用。
 */
export interface TopicOverall {
  /** 表单层：题材 / 具体题材 / 标签 / 频道 / 卖点 / 目标字数 / 节奏（分母恒 7，频道不加项） */
  form: ReturnType<typeof topicStatus>
  /** 证据层：扫榜 / 对标 / 卖点 / 避雷 */
  gate: TopicGate
  passed: number
  total: number
  ok: boolean
}

export function topicOverall(
  project: Partial<Project> | null | undefined,
  board: TopicBoard,
  ev: TopicEvidence,
): TopicOverall {
  const form = topicStatus(project)
  const gate = topicGate(board, ev)
  const passed = form.passed + gate.done
  const total = form.total + gate.total
  return { form, gate, passed, total, ok: total > 0 && passed === total }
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
