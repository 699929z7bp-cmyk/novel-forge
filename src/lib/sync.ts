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
import type { ID, OutboxRow, Project, SyncMetaRow } from '../db/types'

const URL_KEY = 'nf:sync-url'

/**
 * 从自己的服务器打开时，服务器地址就是当前域名（同源）；
 * 开发/预览端口下留空，让人自己填，免得把 4173 当成 API 地址。
 */
export function defaultBaseUrl(): string {
  if (typeof window === 'undefined') return ''
  const { origin, port } = window.location
  if (!origin || origin === 'null' || port === '5173' || port === '4173') return ''
  return origin.replace(/\/+$/, '')
}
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
    // 先看「记住的」本地 token（关掉浏览器也在），再看老版本留在会话里的
    const token = localStorage.getItem(TOKEN_KEY) ?? safeSession()?.getItem(TOKEN_KEY) ?? memToken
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
    // 记住登录：token 落本地，下次打开直接是登录状态；服务端 30 天后过期会自动要求重登
    localStorage.setItem(TOKEN_KEY, s.token)
    safeSession()?.removeItem(TOKEN_KEY)
  } catch {
    /* 隐私模式：只留内存 */
  }
}

export function clearSettings(): void {
  memToken = ''
  try {
    localStorage.removeItem(URL_KEY)
    localStorage.removeItem(TOKEN_KEY)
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
  if (res.status === 401) {
    // token 过期或被服务端作废：清掉记住的登录，界面会回到「未登录」，用户重新输一次密码即可
    clearSettings()
    throw new HttpError(401, '登录已过期，请重新输入密码登录')
  }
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
  /** 被云端墓碑挡下的旧稿条数（那一行已经被删了，推上去作废） */
  blocked: number
  rev: number
}

export async function pushProject(projectId: ID): Promise<PushResult> {
  const s = mustSettings()
  const p = await db.projects.get(projectId)
  if (!p?.gid) throw new HttpError(0, '项目还没登记到云端')

  await flushOutbox()
  const queued = (await db.outbox.where('projectId').equals(projectId).limit(OP_BATCH).toArray()) as OutboxRow[]
  if (!queued.length) return { pushed: 0, merged: 0, merges: [], blocked: 0, rev: (await metaOf(projectId)).lastRev }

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

  const res = await api<{ rev: number; applied: string[]; merges?: Array<{ opId: string; sections: string[] }>; blocked?: Array<{ opId: string; at: number }> }>(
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
  return { pushed: ops.length, merged: merges.length, merges, blocked: (res.blocked ?? []).length, rev: res.rev }
}

export interface PullResult {
  applied: number
  removed: number
  rev: number
  /** 实际拉了几页（一页 500 行），大书才会 >1 */
  pages: number
  /** 到了页数上限还没拉完：留个记号，别让人以为同步完了 */
  truncated: boolean
}

export interface RawRow {
  tbl: string
  gid: string
  payload: Record<string, unknown>
  rev: number
  deleted_at: string | null
}

/** 把一批远端行落到本地：id 按 gid 找回，写入期间暂停记账（否则会自己喂自己） */
export interface TombRow {
  tbl: string
  gid: string
  at: number
}

/**
 * 墓碑先落地：本地这一行比墓碑还旧，说明它早就被删了。
 * 光靠「拉到删除行」不够——离线太久、中间那几页没拉到的设备，会一直留着那行。
 */
async function applyTombs(tombs: TombRow[] | undefined): Promise<number> {
  if (!tombs?.length) return 0
  const resume = pauseOutbox()
  let removed = 0
  try {
    for (const t of tombs) {
      if (!(GID_TABLES as readonly string[]).includes(t.tbl)) continue
      const table = db.table(t.tbl as GidTable)
      const local = (await table.where('gid').equals(t.gid).first()) as { id?: number; updatedAt?: number } | undefined
      if (local?.id == null) continue
      if (Number(local.updatedAt ?? 0) > Number(t.at)) continue
      await table.delete(local.id)
      removed += 1
    }
  } finally {
    resume()
  }
  return removed
}

async function applyRows(rows: RawRow[]): Promise<{ applied: number; removed: number }> {
  const resume = pauseOutbox()
  let applied = 0
  let removed = 0
  try {
    for (const r of rows) {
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
  return { applied, removed }
}

/** 一页 500 行；页数上限防服务端 hasMore 永远为真的死循环（20000 行，够一本超长篇全量） */
const PULL_PAGE = 500
const PULL_MAX_PAGES = 40

export async function pullProject(projectId: ID): Promise<PullResult> {
  const s = mustSettings()
  const p = await db.projects.get(projectId)
  if (!p?.gid) throw new HttpError(0, '项目还没登记到云端')
  const meta = await metaOf(projectId)

  // 大书一次拉不完：按行自身的 rev 往前推游标，直到服务端说没有更多
  let since = meta.lastRev
  let applied = 0
  let removed = 0
  let pages = 0
  let more = true
  while (more && pages < PULL_MAX_PAGES) {
    const res = await api<{ rev: number; rows: RawRow[]; hasMore?: boolean; tombs?: TombRow[] }>(
      `/sync/pull?projectGid=${encodeURIComponent(p.gid)}&since=${since}&limit=${PULL_PAGE}`,
      {},
      s,
    )
    removed += await applyTombs(res.tombs)
    const r = await applyRows(res.rows)
    applied += r.applied
    removed += r.removed
    pages += 1
    // 游标只认「实际应用到的最后一行」，不能直接跳到项目 rev，否则中间那些页就被跳过了
    if (res.rows.length) since = Math.max(since, Number(res.rows[res.rows.length - 1].rev) || since)
    more = res.hasMore === true && res.rows.length > 0
  }

  await patchMeta(projectId, { lastRev: since, lastPullAt: Date.now() })
  return { applied, removed, rev: since, pages, truncated: more }
}

/** 一轮完整同步：先推本地改动，再把别人的改动拉下来 */
export async function syncProject(projectId: ID): Promise<{ push: PushResult; pull: PullResult }> {
  const push = await pushProject(projectId)
  const pull = await pullProject(projectId)
  return { push, pull }
}

/* ---------------- 账号：用户名 + 密码 ---------------- */

const USER_KEY = 'nf:sync-user'

/** 上次登录用的用户名，下次打开直接填好 */
export function lastUsername(): string {
  try {
    return localStorage.getItem(USER_KEY) ?? ''
  } catch {
    return ''
  }
}

async function authPost(
  baseUrl: string,
  path: '/auth/register' | '/auth/signin',
  username: string,
  password: string,
): Promise<{ username: string } & SyncSettings> {
  const base = baseUrl.trim().replace(/\/+$/, '')
  if (!base) throw new HttpError(0, '先填服务器地址')
  const res = await fetch(base + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: username.trim(), password }),
  })
  const data = (await res.json().catch(() => ({}))) as {
    token?: string
    user?: { username?: string }
    error?: string
  }
  if (!res.ok || !data.token) throw new HttpError(res.status, data.error ?? '登录失败')
  const s = { baseUrl: base, token: data.token }
  writeSettings(s)
  const name = data.user?.username ?? username.trim()
  try {
    localStorage.setItem(USER_KEY, name)
  } catch {
    /* 存不住就下次手打 */
  }
  return { ...s, username: name }
}

/** 注册：成功即登录，不用再登一次 */
export const register = (baseUrl: string, username: string, password: string) =>
  authPost(baseUrl, '/auth/register', username, password)

/** 登录：用的是注册时的用户名和密码 */
export const signin = (baseUrl: string, username: string, password: string) =>
  authPost(baseUrl, '/auth/signin', username, password)

/* ---------------- 协作：邀请 / 加入 ---------------- */

export interface InviteInfo {
  code: string
  role: string
  expiresInDays: number
}

/** 生成一次性邀请码（只有所有者能生成；不是所有者时服务端回 403） */
export async function createInvite(projectGid: string, role: 'editor' | 'reader'): Promise<InviteInfo> {
  const s = mustSettings()
  return api<InviteInfo>(`/projects/${encodeURIComponent(projectGid)}/invite`, { method: 'POST', body: { role } }, s)
}

/** 加入者的本地库里还没有这本书：先用云端那份 payload 建一行，再拉全量 */
const blankProject = {
  genreGroup: '',
  subGenres: [] as string[],
  tags: [] as string[],
  pitch: '',
  channel: '',
  targetWords: 0,
  chapterWords: 0,
  dailyWords: 0,
  stockWords: 0,
  startDate: '',
}

export interface JoinResult {
  projectId: ID
  title: string
  role: string
  applied: number
  /** 本地库里新建了一本（真·新加入） */
  created: boolean
}

/**
 * 把云端的一本书落地到本机：没有就按云端那份 payload 建一本，再把这本的行全部应用一遍。
 * 建行期间暂停记账，updatedAt 放到最早 —— 保证随后拉下来的「真身」一定赢占位行。
 */
async function adopt(gid: string): Promise<{ projectId: ID; created: boolean; applied: number; title: string }> {
  const s = mustSettings()
  const res = await api<{ rev: number; rows: RawRow[] }>(
    `/sync/pull?projectGid=${encodeURIComponent(gid)}&since=0&limit=500`,
    {},
    s,
  )
  // 按 gid 认书，不靠「第一行」：pull 的返回里可能有别的项目（服务端已按项目过滤，这里再守一道）
  const projectRow = res.rows.find((x) => x.tbl === 'projects' && x.gid === gid && !x.deleted_at)
  const payload = { ...(projectRow?.payload ?? {}) }
  delete payload.__updatedAt
  delete payload.__at
  const title = String(payload.title ?? '').trim() || '云端项目'

  let local = await db.projects.where('gid').equals(gid).first()
  const created = !local
  if (!local) {
    const resume = pauseOutbox()
    try {
      const id = (await db.projects.add({
        ...blankProject,
        ...payload,
        title,
        gid,
        createdAt: Number(payload.createdAt ?? Date.now()),
        updatedAt: Number(payload.updatedAt ?? 1) || 1,
      } as Project)) as number
      local = await db.projects.get(id)
    } finally {
      resume()
    }
  }
  const projectId = local!.id!
  // 交给 pullProject 走分页，大书也不会只进来一页
  const pull = await pullProject(projectId)
  return { projectId, created, applied: pull.applied, title }
}

export async function acceptInvite(code: string): Promise<JoinResult> {
  const s = mustSettings()
  const r = await api<{ projectGid: string; role: string }>(
    '/projects/join',
    { method: 'POST', body: { code: code.trim().toUpperCase() } },
    s,
  )
  const a = await adopt(r.projectGid)
  return { projectId: a.projectId, title: a.title, role: r.role, applied: a.applied, created: a.created }
}

export interface RemoteProject {
  gid: string
  title: string
  rev: number
  role: string
}

/** 我这个账号在云端有哪些书 */
export async function listRemoteProjects(): Promise<RemoteProject[]> {
  const s = mustSettings()
  const r = await api<{ projects: RemoteProject[] }>('/projects', {}, s)
  return r.projects ?? []
}

export interface RestoreResult {
  /** 云端一共几本 */
  total: number
  /** 这次新落地到本机的本数 */
  created: number
  /** 一共应用了多少行 */
  applied: number
}

/**
 * 登录之后的「把账号里的书搬回这台电脑」：
 * 本地没有的整本落地，本地已有的只拉增量。
 */
export async function restoreAll(): Promise<RestoreResult> {
  const list = await listRemoteProjects()
  let created = 0
  let applied = 0
  for (const p of list) {
    const local = await db.projects.where('gid').equals(p.gid).first()
    if (local?.id != null) {
      const r = await pullProject(local.id)
      applied += r.applied
      continue
    }
    const a = await adopt(p.gid)
    if (a.created) created += 1
    applied += a.applied
  }
  return { total: list.length, created, applied }
}











