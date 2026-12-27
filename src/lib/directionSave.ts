/**
 * 方向的「保存」不再是一行 update：锁定、版本、改动记录都在这里。
 *
 * 为什么集中到一处：页面有五个入口会改方向（选项、纪律、一句话、备注、清理旧决策），
 * 每个都自己 update 一次，就会出现「UI 说改了、历史没记、锁了照样能改」。所有写入
 * 必须走 saveDirection / lockDirection / unlockDirection。
 */
import { db, now } from '../db/db'
import { stampFields } from './fieldMerge'
import type { DirectionHistoryEntry, DirectionProfile, ID } from '../db/types'

/** 锁定时不允许改的字段：六维 + 一句话 + 纪律 + 备注 */
export const LOCKED_FIELDS = ['pov', 'structure', 'tone', 'style', 'mainPleasure', 'mainHook', 'oneLine', 'discipline', 'note', 'pillars'] as const

export const FIELD_LABEL: Record<string, string> = {
  pov: '视角',
  structure: '结构',
  tone: '基调',
  style: '文风',
  mainPleasure: '爽点',
  mainHook: '钩子',
  likeWhat: '像什么',
  different: '哪里不一样',
  oneLine: '一句话定位',
  discipline: '写作纪律',
  note: '备注',
  pillars: '补充信息',
}

/** 改了这些，说明「怎么写」变了，要算影响面 */
export const CRITICAL_FIELDS = ['pov', 'structure', 'tone', 'style'] as const

/** 当前操作者：优先同步账号，没登录就记「本机」，绝不记成空白 */
export function directionActor(): string {
  try {
    return localStorage.getItem('nf:sync-user') || '本机'
  } catch {
    return '本机'
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '')

export interface SaveDirectionResult {
  changed: string[]
  version: number
}

/**
 * 只写 patch 里的字段（不是整行覆盖），所以两台设备同时改不同字段时不会互相清掉。
 * 同一字段仍是谁后写谁赢——这是已知边界，至少在版本记录里留得下痕迹。
 */
export async function saveDirection(projectId: ID, patch: Partial<DirectionProfile>, by = directionActor()): Promise<SaveDirectionResult> {
  return db.transaction('rw', db.direction, async () => {
    const cur = await db.direction.get(projectId)
    if (!cur) throw new Error('方向还没建立，刷新后再试')
    const keys = Object.keys(patch).filter((k) => k !== 'updatedAt' && k !== 'version' && k !== 'history') as (keyof DirectionProfile)[]
    if (cur.lockedAt && keys.some((k) => (LOCKED_FIELDS as readonly string[]).includes(k))) {
      throw new Error('方向已锁定：先解锁才能改。锁定就是为了防止写到一半换方向')
    }
    const changedKeys = keys.filter((k) => !same(cur[k], patch[k]))
    if (!changedKeys.length) {
      return { changed: [], version: cur.version ?? 1 }
    }
    const at = now()
    const before: Record<string, unknown> = {}
    const after: Record<string, unknown> = {}
    for (const k of changedKeys) {
      before[k] = cur[k]
      after[k] = patch[k]
    }
    const entry: DirectionHistoryEntry = {
      at,
      by,
      changed: changedKeys.map((k) => FIELD_LABEL[k] ?? String(k)),
      before,
      after,
    }
    const history = [...(cur.history ?? []), entry].slice(-20)
    const version = (cur.version ?? 0) + 1
    // 只给真正改过的字段打时间戳：云端 nf_merge 靠它逐字段比新旧，
    // 这样另一台设备改的「基调」不会被本机顺手带上去的旧「结构」顶掉。
    const fieldAt = stampFields(cur.fieldAt, [...changedKeys.map(String), 'version', 'history', 'updatedAt'], at)
    await db.direction.update(projectId, { ...patch, version, history, updatedAt: at, fieldAt } as Partial<DirectionProfile>)
    return { changed: changedKeys, version }
  })
}

export async function lockDirection(projectId: ID, by = directionActor()): Promise<void> {
  await db.transaction('rw', db.direction, async () => {
    const cur = await db.direction.get(projectId)
    if (!cur) throw new Error('方向还没建立，刷新后再试')
    const at = now()
    const fieldAt = stampFields(cur.fieldAt, ['lockedAt', 'lockedBy', 'updatedAt'], at)
    await db.direction.update(projectId, { lockedAt: at, lockedBy: by, updatedAt: at, fieldAt })
  })
}

export async function unlockDirection(projectId: ID): Promise<void> {
  await db.transaction('rw', db.direction, async () => {
    const cur = await db.direction.get(projectId)
    if (!cur) throw new Error('方向还没建立，刷新后再试')
    const at = now()
    // 用 0 / 空串表示「已解锁」，而不是删字段：删掉的字段在云端合并时会被旧锁重新带回来
    const fieldAt = stampFields(cur.fieldAt, ['lockedAt', 'lockedBy', 'updatedAt'], at)
    await db.direction.update(projectId, { lockedAt: 0, lockedBy: '', updatedAt: at, fieldAt })
  })
}

/** 改关键项前先算：这些内容已经存在，改完可能集体漂移 */
export async function directionImpact(projectId: ID): Promise<{ settings: number; volumes: number; chapters: number; manuscript: number }> {
  const [dims, factions, fingers, volumes, chapters, written] = await Promise.all([
    db.worldDims.where('projectId').equals(projectId).count(),
    db.factions.where('projectId').equals(projectId).count(),
    db.goldenFingers.where('projectId').equals(projectId).count(),
    db.volumes.where('projectId').equals(projectId).count(),
    db.chapters.where('projectId').equals(projectId).count(),
    db.chapters.where('projectId').equals(projectId).toArray(),
  ])
  return {
    settings: dims + factions + fingers,
    volumes,
    chapters,
    manuscript: written.filter((c) => (c.content ?? '').trim().length > 0).length,
  }
}

/** 对比上一版用：把一条历史读成人话，不渲染 JSON */
export function describeEntry(e: DirectionHistoryEntry): string[] {
  // 老库 / 早期云端行可能只有 changed、没有 before/after（P0-3）：一律按空处理，不许整页崩
  return (e.changed ?? []).map((label) => {
    const key = Object.keys(FIELD_LABEL).find((k) => FIELD_LABEL[k] === label) ?? label
    const from = e.before?.[key]
    const to = e.after?.[key]
    const fmt = (v: unknown) => (Array.isArray(v) ? v.filter(Boolean).join(' / ') || '空' : String(v ?? '').trim() || '空')
    return `${label}：${fmt(from)} → ${fmt(to)}`
  })
}
