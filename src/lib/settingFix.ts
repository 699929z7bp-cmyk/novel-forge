import { db } from '../db/db'
import type { ID, PowerTier } from '../db/types'
import { recordHistory } from './settingHistory'

/**
 * 自检「一键修复」四类（U-4）。
 *
 * 这四类恰好是「机器知道该改成什么、只是懒得一条条点」的：
 *   - 没名字      → 补一个占位名（「势力·未命名 2」），作者回头改名即可，但不再对不上正文
 *   - 数值没单位  → 单位作者才知道，所以给一个输入框，一次套到所有没单位的行
 *   - 标了不存在的卷 → 夹到 1..卷数（标了第 9 卷、全书只有 3 卷 → 3）
 *   - 没标第几卷释放 → 作者选一个卷，一次套到所有没标的行
 *
 * 三条纪律：
 *   1. 只改它明确会改的那一个字段，别的一律不动（不做「顺手美化」）
 *   2. 每一处都写一版历史，并返回一个 undo —— 一键修复必须能一键退回去
 *   3. 已经是好的行直接跳过（幂等），不覆盖作者后来手动改的值
 */

export type FixKind = 'unnamed' | 'unit' | 'range' | 'volume'

/** 只取自检条目里跟修复有关的三样，不依赖 AuditItem 的其它字段 */
export interface FixItemLike {
  kind: string
  table: string
  id?: ID
}

export interface FixOption {
  kind: FixKind
  label: string
  count: number
  /** 这条修复到底会做什么（写在按钮旁边，别让作者猜） */
  how: string
  /** 需要作者先给一个值 */
  needs?: 'unit' | 'volume'
}

const KIND_LABEL: Record<FixKind, string> = {
  unnamed: '没名字',
  unit: '数值没单位',
  range: '标了不存在的卷',
  volume: '没标第几卷释放',
}

const KIND_HOW: Record<FixKind, string> = {
  unnamed: '补成「势力·未命名 2」这样的占位名，回头可以改',
  unit: '把你填的单位套到所有没单位的数值上',
  range: '把卷号夹到「第 1 卷 ~ 全书最后一卷」之间',
  volume: '把你选的卷套到所有没标释放卷的条目上',
}

/** 自检条目 → 四类可修项（保持 AUDIT_ORDER 的先后，只留数量 > 0 的） */
export function summarizeFixes(items: FixItemLike[]): FixOption[] {
  const order: FixKind[] = ['unnamed', 'range', 'volume', 'unit']
  const counts = new Map<FixKind, number>()
  for (const it of items) {
    if (order.includes(it.kind as FixKind)) {
      const k = it.kind as FixKind
      counts.set(k, (counts.get(k) ?? 0) + 1)
    }
  }
  return order
    .filter((k) => (counts.get(k) ?? 0) > 0)
    .map((k) => ({
      kind: k,
      label: KIND_LABEL[k],
      count: counts.get(k) ?? 0,
      how: KIND_HOW[k],
      needs: k === 'unit' ? ('unit' as const) : k === 'volume' ? ('volume' as const) : undefined,
    }))
}

const NAME_PREFIX: Record<string, string> = {
  terms: '名词',
  factions: '势力',
  goldenFingers: '金手指',
  numerics: '数值',
}

export interface FixResult {
  /** 真改了几行 */
  changed: number
  /** 跳过几行（已经是好的 / 缺参数） */
  skipped: number
  /** 说清这次动了什么，直接拼给 toast */
  note: string
  undo: () => Promise<number>
}

type Row = Record<string, unknown>

const NAME_TABLES = ['terms', 'factions', 'goldenFingers', 'numerics'] as const
const VOL_TABLES = ['terms', 'factions', 'goldenFingers', 'worldDims', 'power'] as const

/** 自检里叫 numerics，库里那张表叫 numericFacts —— 两套名字在这里对齐一次，别到处散落 */
const TABLE_ALIAS: Record<string, string> = { numerics: 'numericFacts' }
const realTable = (name: string) => TABLE_ALIAS[name] ?? name

/** 表名 → Dexie 表；power 不是一张表（在 powerSystems 的 tiers 数组里），单独处理 */
const tableOf = (name: string) => {
  const t = (db as unknown as Record<string, { get: (id: ID) => Promise<Row | undefined>; put: (r: Row) => Promise<unknown> }>)[
    realTable(name)
  ]
  return t
}

/**
 * 执行修复。
 *
 * @param items 当前自检条目（调用方直接把 auditSettings 的结果传进来，保证「报的就是修的」）
 * @param opts.volumeCount 全书共有几卷 —— range 夹取要用
 */
export async function applyFixes(
  items: FixItemLike[],
  opts: { kinds: FixKind[]; unit?: string; volume?: number; volumeCount?: number },
): Promise<FixResult> {
  const kinds = new Set(opts.kinds)
  const unit = (opts.unit ?? '').trim()
  const volume = Number(opts.volume)
  const volumeCount = Number(opts.volumeCount)
  const before: { table: string; row: Row }[] = []
  let changed = 0
  let skipped = 0

  const touch = async (table: string, id: ID, patch: Row) => {
    const t = tableOf(table)
    if (!t) return false
    const cur = await t.get(id)
    if (!cur) return false
    const after = { ...cur, ...patch, updatedAt: Date.now() }
    await t.put(after)
    // 历史和表名都用真名，否则「历史」抽屉里按表名查不到这一版
    const real = realTable(table)
    before.push({ table: real, row: cur })
    await recordHistory(real, cur, after, '自检修复')
    changed++
    return true
  }

  /* 1. 没名字：按「表前缀·未命名 N」补，N 接着已有的往下排 */
  if (kinds.has('unnamed')) {
    const seq = new Map<string, number>()
    for (const table of NAME_TABLES) seq.set(table, await nextPlaceholderSeq(table, NAME_PREFIX[table]))
    for (const it of items) {
      if (it.kind !== 'unnamed' || it.id == null) continue
      if (!NAME_TABLES.includes(it.table as (typeof NAME_TABLES)[number])) continue
      const t = tableOf(it.table)
      const cur = t ? await t.get(it.id) : undefined
      if (!cur || String(cur.name ?? '').trim()) {
        skipped++
        continue
      }
      const n = (seq.get(it.table) ?? 0) + 1
      seq.set(it.table, n)
      await touch(it.table, it.id, { name: `${NAME_PREFIX[it.table]}·未命名 ${n}` })
    }
  }

  /* 2. 数值没单位：一个输入框套全部 */
  if (kinds.has('unit')) {
    for (const it of items) {
      if (it.kind !== 'unit' || it.table !== 'numerics' || it.id == null) continue
      if (!unit) {
        skipped++
        continue
      }
      const cur = await db.numericFacts.get(it.id)
      if (!cur || String(cur.unit ?? '').trim()) {
        skipped++
        continue
      }
      await touch('numerics', it.id, { unit })
    }
  }

  /* 3. 标了不存在的卷：夹到 1..volumeCount */
  if (kinds.has('range')) {
    for (const it of items) {
      if (it.kind !== 'range' || it.id == null) continue
      if (!VOL_TABLES.includes(it.table as (typeof VOL_TABLES)[number]) || !volumeCount) {
        skipped++
        continue
      }
      if (it.table === 'power') {
        const ok = await patchTier(it.id, (tier) => {
          const v = Number(tier.revealVolume)
          if (!Number.isFinite(v) || (v >= 1 && v <= volumeCount)) return null
          return { revealVolume: Math.min(volumeCount, Math.max(1, Math.round(v))) }
        })
        if (ok) changed++
        else skipped++
        continue
      }
      const t = tableOf(it.table)
      const cur = t ? await t.get(it.id) : undefined
      const v = Number(cur?.revealVolume)
      if (!cur || !Number.isFinite(v) || (v >= 1 && v <= volumeCount)) {
        skipped++
        continue
      }
      await touch(it.table, it.id, { revealVolume: Math.min(volumeCount, Math.max(1, Math.round(v))) })
    }
  }

  /* 4. 没标第几卷释放：作者选的卷套全部 */
  if (kinds.has('volume')) {
    for (const it of items) {
      if (it.kind !== 'volume' || it.id == null) continue
      if (!VOL_TABLES.includes(it.table as (typeof VOL_TABLES)[number]) || !Number.isFinite(volume) || volume < 1) {
        skipped++
        continue
      }
      if (it.table === 'power') {
        const ok = await patchTier(it.id, (tier) => {
          const v = tier.revealVolume
          if (v != null && Number(v) >= 1) return null
          return { revealVolume: Math.round(volume) }
        })
        if (ok) changed++
        else skipped++
        continue
      }
      const t = tableOf(it.table)
      const cur = t ? await t.get(it.id) : undefined
      const v = cur?.revealVolume
      if (!cur || (v != null && Number(v) >= 1)) {
        skipped++
        continue
      }
      await touch(it.table, it.id, { revealVolume: Math.round(volume) })
    }
  }

  const parts = [...new Set(opts.kinds)].map((k) => KIND_LABEL[k]).join(' / ')
  const note = changed ? `${parts}：修好 ${changed} 条${skipped ? `，跳过 ${skipped} 条（已改过或缺参数）` : ''}` : `没有可修的（跳过 ${skipped} 条）`

  const snapshot = before.slice()
  return {
    changed,
    skipped,
    note,
    /** 把这次动过的行原样写回去（历史里也会留一版「撤销自检修复」） */
    undo: async () => {
      // 同一行可能被修两次（补名字 + 补释放卷）：撤销要退到**最早那一版**，
      // 否则后一次的快照会把前一次刚退掉的值又写回去（b15 实测：名字退不掉）
      const seen = new Set<string>()
      let n = 0
      for (const rec of snapshot) {
        const key = `${rec.table}:${String(rec.row.id)}`
        if (seen.has(key)) continue
        seen.add(key)
        const t = tableOf(rec.table)
        if (!t) continue
        const nowRow = await t.get(Number(rec.row.id))
        if (!nowRow) continue
        await t.put(rec.row)
        await recordHistory(rec.table, nowRow, rec.row, '撤销自检修复')
        n++
      }
      return n
    },
  }
}

/** 「势力·未命名 N」里 N 的最大值，接着往下排 */
async function nextPlaceholderSeq(table: string, prefix: string): Promise<number> {
  const t = tableOf(table)
  if (!t) return 0
  const store = (db as unknown as Record<string, { toArray: () => Promise<Row[]> }>)[realTable(table)]
  if (!store) return 0
  const rows = await store.toArray()
  let max = 0
  const re = new RegExp(`^${prefix}·未命名\\s*(\\d+)$`)
  for (const r of rows) {
    const m = re.exec(String(r.name ?? '').trim())
    if (m) max = Math.max(max, Number(m[1]) || 0)
  }
  return max
}

/**
 * 改力量体系里第 index 条（1 起）。tiers 是数组，不是表：
 * 改一条要整行写回，否则会把别的等级冲掉。
 */
async function patchTier(index: number, fn: (tier: PowerTier) => Partial<PowerTier> | null): Promise<boolean> {
  const ps = await db.powerSystems.toCollection().first()
  if (!ps) return false
  const tiers = (ps.tiers ?? []) as PowerTier[]
  const at = index - 1
  if (at < 0 || at >= tiers.length) return false
  const patch = fn(tiers[at])
  if (!patch) return false
  const nextTiers = tiers.map((t, i) => (i === at ? { ...t, ...patch } : t))
  const before = { ...ps }
  const after = { ...ps, tiers: nextTiers, updatedAt: Date.now() }
  await db.powerSystems.put(after as never)
  await recordHistory('powerSystems', before as unknown as Row, after as unknown as Row, '自检修复')
  return true
}

/** 给「数值没单位」预填一个建议值：项目里已经用过最多的那个单位 */
export async function suggestUnit(projectId: ID): Promise<string> {
  const rows = await db.numericFacts.where('projectId').equals(projectId).toArray()
  const tally = new Map<string, number>()
  for (const r of rows) {
    const u = String(r.unit ?? '').trim()
    if (!u) continue
    tally.set(u, (tally.get(u) ?? 0) + 1)
  }
  let best = ''
  let n = 0
  for (const [u, c] of tally) {
    if (c > n) {
      best = u
      n = c
    }
  }
  return best
}
