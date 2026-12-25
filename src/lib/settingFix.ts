import { db } from '../db/db'
import type { ID, PowerTier } from '../db/types'
import { recordHistory } from './settingHistory'

/**
 * 自检「一键修复」（U-4）。
 *
 * 批次 B 把原来的四类收成两类，只留「机器真的知道该改成什么、而且改完不会多出一条假设定」的：
 *   - 标了不存在的卷 → 夹到 1..卷数（标了第 9 卷、全书只有 3 卷 → 3）
 *   - 没标第几卷释放 → 作者选一个卷，一次套到所有没标的行
 *
 * 砍掉的两类，以及为什么不能再留：
 *
 *   - **没名字 → 自动起名**：把「这里缺一个事实」改成了「这里有一个事实」，
 *     起的还是「名词·未命名 2」这种机器名。假名会进正文引用索引、进 AI 上下文、
 *     进导出清单；作者过两周回来，分不清哪条是自己写的、哪条是机器补的。
 *     缺名字是判断题（叫青云宗还是青云剑宗），不是填空题。
 *
 *   - **全书套一个单位**：单位是每一条各自的语义 —— 城墙高用丈、路程用里、人数用人。
 *     一次套一个，等于把二十条数值一起写错，而且错得整整齐齐，回头看根本发现不了。
 *     缺单位的正确出路是逐条补：数值表里「无单位」的徽标就是那个入口。
 *
 * 三条纪律不变：
 *   1. 只改它明确会改的那一个字段，别的一律不动（不做「顺手美化」）
 *   2. 每一处都写一版历史，并返回一个 undo —— 一键修复必须能一键退回去
 *   3. 已经是好的行直接跳过（幂等），不覆盖作者后来手动改的值
 */

export type FixKind = 'range' | 'volume'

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
  needs?: 'volume'
}

const KIND_LABEL: Record<FixKind, string> = {
  range: '标了不存在的卷',
  volume: '没标第几卷释放',
}

const KIND_HOW: Record<FixKind, string> = {
  range: '把卷号夹到「第 1 卷 ~ 全书最后一卷」之间',
  volume: '把你选的卷套到所有没标释放卷的条目上',
}

/** 自检条目 → 两类可修项（保持 AUDIT_ORDER 的先后，只留数量 > 0 的） */
export function summarizeFixes(items: FixItemLike[]): FixOption[] {
  const order: FixKind[] = ['range', 'volume']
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
      needs: k === 'volume' ? ('volume' as const) : undefined,
    }))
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
  opts: { kinds: FixKind[]; volume?: number; volumeCount?: number },
): Promise<FixResult> {
  const kinds = new Set(opts.kinds)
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

  /* 1. 标了不存在的卷：夹到 1..volumeCount */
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

  /* 2. 没标第几卷释放：作者选的卷套全部 */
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
      // 同一行可能被修两次（夹卷号 + 补释放卷）：撤销要退到**最早那一版**，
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
