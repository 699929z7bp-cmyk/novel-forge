/**
 * 客户端 ↔ 服务端的同步适配器。
 *
 * 三条硬规矩：
 * ① 本地 id 绝不出门：推上去的行要削掉 id（它对别的设备毫无意义，还会撞），回灌时按 gid 找回本地 id
 * ② 拉下来的写入必须暂停记账：否则「拉一笔 → 入队一笔 → 再推回去」会自己喂自己
 * ③ opId 由 (设备 + 表 + gid + 时刻) 组成，重推同一笔拿到的 opId 不变，服务端靠它去重
 */
import { db } from '../db/db'
import { GID_TABLES, newGid, type GidTable } from '../db/gid'
import { ackOutbox, flushOutbox, pauseOutbox } from './outbox'
import type { ID, OutboxRow, SyncMetaRow } from '../db/types'

const URL_KEY = 'nf:sync-url'
const TOKEN_KEY = 'nf:sync-token'
const DEVICE_KEY = 'nf:device-id'

export interface SyncSettings {
  baseUrl: string
  token: string
}

export class HttpError extends Error {
  status: number
  code?: string
  constructor(status: number, message: string, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const safeSession = (): Storage | null => {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage
  } catch {
    return null
  }
}

let memToken = ''

export function readSettings(): SyncSettings | null {
  try {
    const baseUrl = (localStorage.getItem(URL_KEY) ?? '').trim().replace(/\/+$/, '')
    const token = safeSession()?.getItem(TOKEN_KEY) ?? memToken
    if (!baseUrl || !token) return null
    return { baseUrl, token }
  } catch {
    return null
  }
}

export function writeSettings(s: SyncSettings): void {
  memToken = s.token
  try {
    localStorage.setItem(URL_KEY, s.baseUrl.trim().replace(/\/+$/, ''))
    safeSession()?.setItem(TOKEN_KEY, s.token)
  } catch {
    /* 隐私模式：只留内存 */
  }
}

export function clearSettings(): void {
  memToken = ''
  try {
    localStorage.removeItem(URL_KEY)
    safeSession()?.removeItem(TOKEN_KEY)
  } catch {
    /* 同上 */
  }
}

/** 本机代号：用来拼 opId，换机器就是另一台设备的视角 */
export function deviceId(): string {
  try {
    const cur = localStorage.getItem(DEVICE_KEY)
    if (cur) return cur
    const id = newGid()
    localStorage.setItem(DEVICE_KEY, id)
    return id
  } catch {
    return 'no-storage'
  }
}

interface ApiInit {
  method?: string
  body?: unknown
}

async function api<T>(path: string, init: ApiInit, s: SyncSettings): Promise<T> {
  const res = await fetch(s.baseUrl + path, {
    method: init.method ?? 'GET',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${s.token}` },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
  const text = await res.text()
  const data = text ? (JSON.parse(text) as { error?: string; code?: string }) : {}
  if (!res.ok) throw new HttpError(res.status, data.error ?? `服务端返回 ${res.status}`, data.code)
  return data as T
}

async function metaOf(projectId: ID): Promise<SyncMetaRow> {
  const cur = await db.syncMeta.get(projectId)
  return cur ?? { projectId, lastRev: 0, lastPullAt: 0, lastPushAt: 0, deviceId: deviceId() }
}

async function patchMeta(projectId: ID, patch: Partial<SyncMetaRow>): Promise<void> {
  const cur = await metaOf(projectId)
  await db.syncMeta.put({ ...cur, ...patch, projectId })
}

const mustSettings = (): SyncSettings => {
  const s = readSettings()
  if (!s) throw new HttpError(0, '还没登录同步账号')
  return s
}

/** 把本地项目登记到云端（占用它的 gid）；已在云上则直接返回 */
export async function linkProject(projectId: ID): Promise<{ gid: string; created: boolean }> {
  const s = mustSettings()
  const p = await db.projects.get(projectId)
  if (!p) throw new HttpError(0, '项目不在本机')
  const gid = p.gid ?? newGid()
  if (!p.gid) await db.projects.update(projectId, { gid })
  try {
    await api('/projects', { method: 'POST', body: { title: p.title, gid } }, s)
    return { gid, created: true }
  } catch (e) {
    if (e instanceof HttpError && e.status === 409) return { gid, created: false }
    throw e
  }
}

const opIdOf = (row: OutboxRow): string => `${deviceId()}:${row.tbl}:${row.gid}:${row.at}`

const OP_BATCH = 200

export interface MergeNote {
  tbl: string
  gid: string
  /** 被远端新值顶掉的字段名（比如 goal、title） */
  sections: string[]
}

export interface PushResult {
  pushed: number
  /** 服务端按分区裁决、把本地值顶掉的块数 */
  merged: number
  /** 到底是哪几块，给界面说人话用 */
  merges: MergeNote[]
  rev: number
}

export async function pushProject(projectId: ID): Promise<PushResult> {
  const s = mustSettings()
  const p = await db.projects.get(projectId)
  if (!p?.gid) throw new HttpError(0, '项目还没登记到云端')

  await flushOutbox()
  const queued = (await db.outbox.where('projectId').equals(projectId).limit(OP_BATCH).toArray()) as OutboxRow[]
  if (!queued.length) return { pushed: 0, merged: 0, merges: [], rev: (await metaOf(projectId)).lastRev }

  const ops: Array<{ opId: string; tbl: string; gid: string; op: 'upsert' | 'delete'; payload?: unknown }> = []
  for (const q of queued) {
    if (q.op === 'delete') {
      ops.push({ opId: opIdOf(q), tbl: q.tbl, gid: q.gid, op: 'delete' })
      continue
    }
    const row = (await db.table(q.tbl).where('gid').equals(q.gid).first()) as Record<string, unknown> | undefined
    if (!row) {
      // 行已经没了：按删除推，免得云端留一条僵尸
      ops.push({ opId: opIdOf(q), tbl: q.tbl, gid: q.gid, op: 'delete' })
      continue
    }
    const { id: _id, ...rest } = row
    ops.push({ opId: opIdOf(q), tbl: q.tbl, gid: q.gid, op: 'upsert', payload: { ...rest, __updatedAt: row.updatedAt } })
  }

  const res = await api<{ rev: number; applied: string[]; merges?: Array<{ opId: string; sections: string[] }> }>(
    '/sync/push',
    { method: 'POST', body: { projectGid: p.gid, ops } },
    s,
  )
  await ackOutbox(queued.map((q) => ({ tbl: q.tbl, gid: q.gid })))
  await patchMeta(projectId, { lastPushAt: Date.now() })
  const byOp = new Map(ops.map((o) => [o.opId, o]))
  const merges: MergeNote[] = (res.merges ?? []).map((m) => {
    const o = byOp.get(m.opId)
    return { tbl: o?.tbl ?? '?', gid: o?.gid ?? '', sections: m.sections }
  })
  return { pushed: ops.length, merged: merges.length, merges, rev: res.rev }
}

export interface PullResult {
  applied: number
  removed: number
  rev: number
}

export async function pullProject(projectId: ID): Promise<PullResult> {
  const s = mustSettings()
  const p = await db.projects.get(projectId)
  if (!p?.gid) throw new HttpError(0, '项目还没登记到云端')
  const meta = await metaOf(projectId)
  const res = await api<{
    rev: number
    rows: Array<{ tbl: string; gid: string; payload: Record<string, unknown>; rev: number; deleted_at: string | null }>
  }>(`/sync/pull?projectGid=${encodeURIComponent(p.gid)}&since=${meta.lastRev}&limit=500`, {}, s)

  const resume = pauseOutbox()
  let applied = 0
  let removed = 0
  try {
    for (const r of res.rows) {
      if (!(GID_TABLES as readonly string[]).includes(r.tbl)) continue
      const table = db.table(r.tbl as GidTable)
      const local = (await table.where('gid').equals(r.gid).first()) as { id?: number } | undefined
      if (r.deleted_at) {
        if (local?.id != null) {
          await table.delete(local.id)
          removed += 1
        }
        continue
      }
      const payload = { ...(r.payload ?? {}) }
      delete payload.__updatedAt
      delete payload.__at
      if (local?.id != null) await table.put({ ...payload, id: local.id, gid: r.gid })
      else await table.put({ ...payload, gid: r.gid })
      applied += 1
    }
  } finally {
    resume()
  }
  await patchMeta(projectId, { lastRev: res.rev, lastPullAt: Date.now() })
  return { applied, removed, rev: res.rev }
}

/** 一轮完整同步：先推本地改动，再把别人的改动拉下来 */
export async function syncProject(projectId: ID): Promise<{ push: PushResult; pull: PullResult }> {
  const push = await pushProject(projectId)
  const pull = await pullProject(projectId)
  return { push, pull }
}

/** 发验证码。服务端开了 ALLOW_DEV_CODE 时会把码直接回给界面（还没接 SMTP） */
export async function requestCode(baseUrl: string, email: string): Promise<string | null> {
  const base = baseUrl.trim().replace(/\/+$/, '')
  const res = await fetch(base + '/auth/code', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: email.trim() }),
  })
  const data = (await res.json().catch(() => ({}))) as { code?: string; error?: string }
  if (!res.ok) throw new HttpError(res.status, data.error ?? '验证码没发出去')
  return data.code ?? null
}

/** 换 token。成功后写进本次会话，返回可用设置 */
export async function signIn(baseUrl: string, email: string, code: string): Promise<SyncSettings> {
  const base = baseUrl.trim().replace(/\/+$/, '')
  const res = await fetch(base + '/auth/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: email.trim(), code: code.trim() }),
  })
  const data = (await res.json().catch(() => ({}))) as { token?: string; error?: string }
  if (!res.ok || !data.token) throw new HttpError(res.status, data.error ?? '登录失败')
  const s = { baseUrl: base, token: data.token }
  writeSettings(s)
  return s
}
