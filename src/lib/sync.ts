/**
 * 客户端 ↔ 云端的同步适配器。
 *
 * 现在没有「服务器」了：所有请求直接打到腾讯云开发的网关，落到 PostgreSQL 里的 nf_* 函数。
 * 于是 —— 任何一台电脑都不需要开着，谁打开网页谁就能读写同一份数据。
 *
 * 三条硬规矩不变：
 * ① 本地 id 绝不出门：推上去的行要削掉 id（它对别的设备毫无意义，还会撞），回灌时按 gid 找回本地 id
 * ② 拉下来的写入必须暂停记账：否则「拉一笔 → 入队一笔 → 再推回去」会自己喂自己
 * ③ opId 由 (设备 + 表 + gid + 时刻) 组成，重推同一笔拿到的 opId 不变，云端靠它去重
 */
import { db } from '../db/db'
import { GID_TABLES, newGid, type GidTable } from '../db/gid'
import { ackOutbox, flushOutbox, pauseOutbox } from './outbox'
import { hashPassword, CloudError, getBaseUrl, rpc } from './cloud'
import { mergeFields, stampMap } from './fieldMerge'
import type { ID, OutboxRow, Project, SyncMetaRow } from '../db/types'
import { snapshotChapter } from './snapshots'
import { applyServerRoles, setActiveGid } from './permission'
import { appendLedger } from './syncLedger'

/** 云端地址固定：这台 CloudBase 环境的网关，用户不用填也不用记 */
export function defaultBaseUrl(): string {
  return getBaseUrl()
}

const TOKEN_KEY = 'nf:sync-token'
const DEVICE_KEY = 'nf:device-id'

export interface SyncSettings {
  baseUrl: string
  token: string
}

/** 老代码里用 HttpError 表示「带状态码的失败」，现在统一由云层抛，别名留着免得改一堆引用 */
export { CloudError as HttpError }

const safeSession = (): Storage | null => {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage
  } catch {
    return null
  }
}

let memToken = ''

/** 只要本地还记着登录令牌，就算「已登录」；地址永远是固定的云端网关 */
export function readSettings(): SyncSettings | null {
  try {
    const token = localStorage.getItem(TOKEN_KEY) ?? safeSession()?.getItem(TOKEN_KEY) ?? memToken
    if (!token) return null
    return { baseUrl: getBaseUrl(), token }
  } catch {
    return null
  }
}

export function writeSettings(s: SyncSettings): void {
  memToken = s.token
  try {
    // 记住登录：token 落本地，下次打开直接是登录状态
    localStorage.setItem(TOKEN_KEY, s.token)
    safeSession()?.removeItem(TOKEN_KEY)
  } catch {
    /* 隐私模式：只留内存 */
  }
}

export function clearSettings(): void {
  memToken = ''
  try {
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
  if (!s) throw new CloudError(0, '还没登录同步账号')
  return s
}

/**
 * 带登录态的调用。token 被云端判无效（28000/28P01）时，顺手把本机记住的登录清掉，
 * 界面会回到「未登录」，用户重输一次密码就能接着用 —— 而不是一直撞 401。
 */
async function call<T>(fn: string, params: Record<string, unknown>, token?: string): Promise<T> {
  try {
    return await rpc<T>(fn, params, token)
  } catch (e) {
    if (e instanceof CloudError && e.status === 401) {
      clearSettings()
      throw new CloudError(401, '登录已过期，请重新输入密码登录')
    }
    throw e
  }
}

/** 把本地项目登记到云端（占用它的 gid）；已在云上则直接返回 */
export async function linkProject(projectId: ID): Promise<{ gid: string; created: boolean }> {
  const s = mustSettings()
  const p = await db.projects.get(projectId)
  if (!p) throw new CloudError(0, '项目不在本机')
  const gid = p.gid ?? newGid()
  if (!p.gid) await db.projects.update(projectId, { gid })
  try {
    await call<{ gid: string; title: string }>('nf_project_create', { p_title: p.title, p_gid: gid }, s.token)
    return { gid, created: true }
  } catch (e) {
    if (e instanceof CloudError && e.status === 409) return { gid, created: false }
    throw e
  }
}

/**
 * 重新登记到当前账号：这本书的云端条目挂在别的账号名下（推送回 403 not owner），
 * 这里换一个新 gid、在当前账号名下新建云端条目，清空旧队列后由正常推送整批上去。
 * 旧账号名下那份不会被改动，本机此后只认新条目。
 */
export async function relinkProject(projectId: ID): Promise<{ gid: string; created: boolean }> {
  const s = mustSettings()
  const p = await db.projects.get(projectId)
  if (!p) throw new CloudError(0, '项目不在本机')
  const gid = newGid()
  const oldGid = p.gid
  // 换新身份，清掉旧队列，避免往旧条目残留推送
  await db.projects.update(projectId, { gid })
  await db.outbox.where('projectId').equals(projectId).delete()
  // 新云端条目从 rev 0 开始拉，旧水位不能沿用
  await db.syncMeta.delete(projectId)
  if (oldGid) {
    try { localStorage.removeItem(`${SEED_KEY}${oldGid}`) } catch { /* 存不住无妨 */ }
  }
  try {
    await call<{ gid: string; title: string }>('nf_project_create', { p_title: p.title, p_gid: gid }, s.token)
    return { gid, created: true }
  } catch (e) {
    if (e instanceof CloudError && e.status === 409) return { gid, created: false }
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
  /** 本机想推、但没赢的那几段旧值；界面拿它做「保留本机」 */
  local?: Record<string, unknown>
}

export interface PushResult {
  pushed: number
  /** 云端按分区裁决、把本地值顶掉的块数 */
  merged: number
  /** 到底是哪几块，给界面说人话用 */
  merges: MergeNote[]
  /** 被云端墓碑挡下的旧稿条数（那一行已经被删了，推上去作废） */
  blocked: number
  rev: number
}

interface OutOp {
  opId: string
  tbl: string
  gid: string
  op: 'upsert' | 'delete'
  payload?: unknown
}

/** 把 outbox 里攒的改动组成 nf_push 要的那一坨；行已经不在了就按删除推，免得云端留僵尸 */
async function buildOps(queued: OutboxRow[]): Promise<OutOp[]> {
  const ops: OutOp[] = []
  for (const q of queued) {
    if (q.op === 'delete') {
      ops.push({ opId: opIdOf(q), tbl: q.tbl, gid: q.gid, op: 'delete' })
      continue
    }
    const row = (await db.table(q.tbl).where('gid').equals(q.gid).first()) as Record<string, unknown> | undefined
    if (!row) {
      ops.push({ opId: opIdOf(q), tbl: q.tbl, gid: q.gid, op: 'delete' })
      continue
    }
    const { id: _id, fieldAt, ...rest } = row
    const fieldStamps = stampMap(fieldAt)
    ops.push({
      opId: opIdOf(q),
      tbl: q.tbl,
      gid: q.gid,
      op: 'upsert',
      // __at 是字段级时间戳：服务端 nf_merge 按它逐字段裁决；
      // 没有 fieldAt 的老表仍只带 __updatedAt，行为不变。
      payload: {
        ...rest,
        __updatedAt: row.updatedAt,
        ...(Object.keys(fieldStamps).length ? { __at: fieldStamps } : {}),
      },
    })
  }
  return ops
}

/**
 * 整本书被删掉了：db.projects 里已经没有这一行，常规 push 找不到 gid。
 * 删除前先把 gid 记在这里，删完拿它把墓碑推上去；推不掉就留着，下次联网再推。
 */
const PD_KEY = 'nf:pending-deletes'

function pendingDeletes(): Record<string, string> {
  try {
    const raw = localStorage.getItem(PD_KEY)
    return raw ? (JSON.parse(raw) as Record<string, string>) : {}
  } catch {
    return {}
  }
}

export function notePendingDelete(projectId: ID, gid: string): void {
  try {
    const all = pendingDeletes()
    all[String(projectId)] = gid
    localStorage.setItem(PD_KEY, JSON.stringify(all))
  } catch {
    /* 存不住就算了，下一次删除再试 */
  }
}

/**
 * 把「已经删掉的整本书」在云端也收走：直接删掉整个项目，成员、实体、正文、审计一起级联。
 * 推不掉（没网、令牌过期）就留在名单里，自动同步下一轮接着来。
 */
export async function pushPendingDeletes(): Promise<number> {
  const all = pendingDeletes()
  const ids = Object.keys(all)
  if (!ids.length || !readSettings()) return 0
  let done = 0
  const s = mustSettings()
  for (const key of ids) {
    const gid = all[key]
    const projectId = Number(key)
    try {
      await call('nf_project_delete', { p_gid: gid }, s.token)
    } catch (e) {
      // 这条墓碑对应的书不属于当前账号（换号 / 旧设备）：删不掉就别反复撞，移出名单
      if (e instanceof CloudError && (e.status === 403 || /owner/i.test(e.message))) {
        delete all[key]
        localStorage.setItem(PD_KEY, JSON.stringify(all))
        continue
      }
      throw e
    }
    // 云端已经整本没了，本机攒的那些行级墓碑也就没有意义了
    await db.outbox.where('projectId').equals(projectId).delete()
    await db.syncMeta.delete(projectId)
    delete all[key]
    localStorage.setItem(PD_KEY, JSON.stringify(all))
    done += 1
  }
  return done
}

/**
 * 老书第一次登记到云端时用：outbox 只记「改动」，本来就在本机的老书一条改动都没有，
 * 于是云端会出现「有条目、内容是空的」，换台设备登录只看到空壳。
 * 这里把这本书现有的行整批入队，交给正常的 push 流程推上去；
 * 已经在队列里的行（唯一索引 tbl+gid 冲突）直接跳过，可重复调用。
 */
const SEED_KEY = 'nf:seeded:'
const seededMark = (gid: string): boolean => {
  try {
    return localStorage.getItem(SEED_KEY + gid) !== null
  } catch {
    return true
  }
}
const setSeededMark = (gid: string, n: number): void => {
  try {
    localStorage.setItem(SEED_KEY + gid, String(n))
  } catch {
    /* 隐私模式写不了就算了，下次再补一遍也无害（opId 幂等） */
  }
}

export async function seedOutbox(projectId: ID): Promise<number> {
  let n = 0
  const add = async (tbl: string, gid: string, at: number) => {
    try {
      await db.outbox.add({ projectId, tbl, gid, op: 'upsert', at, tries: 0 } as OutboxRow)
      n += 1
    } catch {
      /* 已在队列里，跳过 */
    }
  }
  const p = await db.projects.get(projectId)
  if (p?.gid) await add('projects', p.gid, p.updatedAt ?? Date.now())
  for (const tbl of GID_TABLES) {
    if (tbl === 'projects') continue
    const rows = (await db
      .table(tbl)
      .filter((r) => (r as { projectId?: ID }).projectId === projectId)
      .toArray()) as Array<{ gid?: string; updatedAt?: number }>
    for (const row of rows) {
      if (!row.gid) continue
      await add(tbl, row.gid, row.updatedAt ?? Date.now())
    }
  }
  return n
}

export async function pushProject(projectId: ID): Promise<PushResult> {
  const s = mustSettings()
  const p = await db.projects.get(projectId)
  if (!p?.gid) throw new CloudError(0, '项目还没登记到云端')

  await flushOutbox()
  let queued = (await db.outbox.where('projectId').equals(projectId).limit(OP_BATCH).toArray()) as OutboxRow[]
  /* 这本书在本机还是「一条改动都没推过」的状态（老书、换账号、换设备都会这样）：
   * 先把它现有的行整批入队再推，否则云端只有条目、内容是空的。
   * 队列里已经有改动的行不要跳过这一步：seedOutbox 按 tbl+gid 幂等，
   * 只补没进队列的行，并把「已补过」的标记落下来，否则下一次空队列会再补一遍。
   * 每本书只补一次，标记落在本项目 gid 上，之后照常走增量。 */
  if (!seededMark(p.gid)) {
    const seeded = await seedOutbox(projectId)
    setSeededMark(p.gid, seeded)
    if (seeded) {
      queued = (await db.outbox.where('projectId').equals(projectId).limit(OP_BATCH).toArray()) as OutboxRow[]
    }
  }
  if (!queued.length) return { pushed: 0, merged: 0, merges: [], blocked: 0, rev: (await metaOf(projectId)).lastRev }

  const ops = await buildOps(queued)

  const res = await call<{
    rev: number
    applied: string[]
    merges?: Array<{ opId: string; sections: string[] }>
    blocked?: Array<{ opId: string; at: number }>
  }>('nf_push', { p_gid: p.gid, p_ops: ops }, s.token)
  await ackOutbox(queued.map((q) => ({ tbl: q.tbl, gid: q.gid })))
  await patchMeta(projectId, { lastPushAt: Date.now() })
  const byOp = new Map(ops.map((o) => [o.opId, o]))
  const merges: MergeNote[] = (res.merges ?? []).map((m) => {
    const o = byOp.get(m.opId)
    const payload = (o?.payload ?? {}) as Record<string, unknown>
    const local: Record<string, unknown> = {}
    for (const key of m.sections) {
      if (Object.prototype.hasOwnProperty.call(payload, key)) local[key] = payload[key]
    }
    return { tbl: o?.tbl ?? '?', gid: o?.gid ?? '', sections: m.sections, local }
  })
  const result: PushResult = { pushed: ops.length, merged: merges.length, merges, blocked: (res.blocked ?? []).length, rev: res.rev }
  // 记账落失败不影响同步；空转轮次由 appendLedger 自己过滤
  void appendLedger(projectId, 'push', {
    pushed: result.pushed,
    blocked: result.blocked,
    merges: merges.map((m) => ({ tbl: m.tbl, gid: m.gid, sections: m.sections, local: m.local })),
  })
  return result
}

export interface PullResult {
  applied: number
  /** 本地比云端新、被跳过的行数：这些改动还留在 outbox 等着推 */
  skipped: number
  removed: number
  rev: number
  /** 实际拉了几页（一页 500 行），大书才会 >1 */
  pages: number
  /** 到了页数上限还没拉完：留个记号，别让人以为同步完了 */
  truncated: boolean
  /** 被远端覆盖前自动留档的章节正文份数（后悔药） */
  archived: number
}

/** 云端回来的行：deleted 是布尔（函数里算好的），兼容老接口的 deleted_at 字段 */
export interface RawRow {
  tbl: string
  gid: string
  payload: Record<string, unknown>
  rev: number
  deleted?: boolean
  deleted_at?: string | null
}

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
      const local = (await table.where('gid').equals(t.gid).first()) as { id?: number; projectId?: ID; updatedAt?: number } | undefined
      if (!local) continue
      if (Number(local.updatedAt ?? 0) > Number(t.at)) continue
      // 有的表主键是 projectId（方向、读者画像、力量体系），没有自增 id；按真实主键删
      const key = local.id ?? local.projectId
      if (key == null) continue
      await table.delete(key)
      removed += 1
    }
  } finally {
    resume()
  }
  return removed
}

async function applyRows(
  rows: RawRow[],
  projectId: ID,
): Promise<{ applied: number; removed: number; skipped: number; archived: number }> {
  const resume = pauseOutbox()
  let applied = 0
  let removed = 0
  let skipped = 0
  // 被远端覆盖前、本地有正文的章节数：这些原稿先留一份快照，不做无声覆盖
  let archived = 0
  try {
    for (const r of rows) {
      if (!(GID_TABLES as readonly string[]).includes(r.tbl)) continue
      const table = db.table(r.tbl as GidTable)
      const local = (await table.where('gid').equals(r.gid).first()) as { id?: number } | undefined
      if (r.deleted === true || r.deleted_at) {
        if (local?.id != null) {
          await table.delete(local.id)
          removed += 1
        }
        continue
      }
      const payload = { ...(r.payload ?? {}) }
      const remoteAt = Number(payload.__updatedAt ?? 0)
      const remoteFieldAt = stampMap(payload.__at)
      delete payload.__updatedAt
      delete payload.__at
      // 云端那行的 projectId 是「推它那台机器」的本地自增号，换机器后对不上；
      // 落地一律改成本机这本书的 id，否则行在库里、页面按 projectId 查却查不到。
      payload.projectId = projectId
      if (local) {
        const localRow = local as { id?: number; updatedAt?: number; fieldAt?: Record<string, number>; content?: string }
        const localAt = Number(localRow.updatedAt ?? 0)
        const localFieldAt = stampMap(localRow.fieldAt)
        const hasFieldStamps = Object.keys(localFieldAt).length > 0 || Object.keys(remoteFieldAt).length > 0
        // 老数据没有字段时间戳：仍按整行时间比，本地新就不让旧稿覆盖
        if (!hasFieldStamps && remoteAt > 0 && localAt > remoteAt) {
          skipped += 1
          continue
        }

        let nextPayload: Record<string, unknown> = payload
        let nextFieldAt: Record<string, number> = remoteFieldAt
        let contentFromRemote = true
        if (hasFieldStamps) {
          // 两边都带 fieldAt / __at：逐字段合并，而不是「本地整行新就整行跳过」。
          // 这样另一台设备改的「基调」能落下来，本机没推的「结构」也不会被顶掉。
          const merged = mergeFields({ ...localRow }, { ...payload, __at: remoteFieldAt }, localAt, remoteAt)
          if (!merged.remoteWins.length) {
            skipped += 1
            continue
          }
          nextPayload = merged.payload
          nextFieldAt = merged.fieldAt
          contentFromRemote = merged.remoteWins.includes('content')
        }

        // 远端要盖本地这一章：本地正文非空就先留一份后悔药，原稿在历史版本里还找得回
        if (r.tbl === 'chapters' && contentFromRemote) {
          const localCh = local as { id: number; projectId: ID; index: number; content?: string }
          if (localCh.content && localCh.content.trim()) {
            await snapshotChapter(localCh, localCh.content, '云端覆盖前自动留档')
            archived += 1
          }
        }
        const written: Record<string, unknown> = {
          ...nextPayload,
          projectId,
          gid: r.gid,
          ...(Object.keys(nextFieldAt).length ? { fieldAt: nextFieldAt } : {}),
        }
        // 自增 id 的表要保住本地 id；projectId 主键的表本来就没有 id，不能塞一个 undefined
        if (localRow.id != null) written.id = localRow.id
        await table.put(written)
        applied += 1
      } else {
        await table.put({
          ...payload,
          gid: r.gid,
          ...(Object.keys(remoteFieldAt).length ? { fieldAt: remoteFieldAt } : {}),
        })
        applied += 1
      }
    }
  } finally {
    resume()
  }
  return { applied, removed, skipped, archived }
}

/** 一页 500 行；页数上限防 hasMore 永远为真的死循环（20000 行，够一本超长篇全量） */
const PULL_PAGE = 500
const PULL_MAX_PAGES = 40

export async function pullProject(projectId: ID): Promise<PullResult> {
  const s = mustSettings()
  const p = await db.projects.get(projectId)
  if (!p?.gid) throw new CloudError(0, '项目还没登记到云端')
  const meta = await metaOf(projectId)

  let since = meta.lastRev
  let applied = 0
  let removed = 0
  let skipped = 0
  let archived = 0
  let pages = 0
  let more = true
  while (more && pages < PULL_MAX_PAGES) {
    const res = await call<{ rev: number; rows: RawRow[]; hasMore?: boolean; tombs?: TombRow[] }>(
      'nf_pull',
      { p_gid: p.gid, p_since: since, p_lim: PULL_PAGE },
      s.token,
    )
    removed += await applyTombs(res.tombs)
    const r = await applyRows(res.rows ?? [], projectId)
    applied += r.applied
    skipped += r.skipped
    removed += r.removed
    archived += r.archived
    pages += 1
    // 游标只认「实际应用到的最后一行」，不能直接跳到项目 rev，否则中间那些页就被跳过了
    if (res.rows?.length) since = Math.max(since, Number(res.rows[res.rows.length - 1].rev) || since)
    more = res.hasMore === true && res.rows.length > 0
  }

  await patchMeta(projectId, { lastRev: since, lastPullAt: Date.now() })
  const result: PullResult = { applied, skipped, removed, rev: since, pages, truncated: more, archived }
  void appendLedger(projectId, 'pull', {
    pulled: applied,
    removed,
    archived,
    truncated: more,
  })
  return result
}

/** 一轮完整同步：先推本地改动，再把别人的改动拉下来 */
export async function syncProject(projectId: ID): Promise<{ push: PushResult; pull: PullResult }> {
  const push = await pushProject(projectId)
  const pull = await pullProject(projectId)
  return { push, pull }
}

/* ---------------- 账号：用户名 + 密码（不碰邮箱） ---------------- */

const USER_KEY = 'nf:sync-user'

/** 上次登录用的用户名，下次打开直接填好 */
export function lastUsername(): string {
  try {
    return localStorage.getItem(USER_KEY) ?? ''
  } catch {
    return ''
  }
}

async function authCall(
  fn: 'nf_register' | 'nf_signin',
  username: string,
  password: string,
): Promise<{ username: string; restored?: boolean } & SyncSettings> {
  const name = username.trim()
  if (name.length < 2) throw new CloudError(400, '用户名至少 2 个字')
  if (password.length < 6) throw new CloudError(400, '密码至少 6 位')
  // 先在本机把密码派生成哈希，明文密码永远不离开这台电脑
  const p_hash = await hashPassword(name, password)
  let r: { token: string; user: { id: string; username: string }; restored?: boolean }
  try {
    r = await rpc<{ token: string; user: { id: string; username: string }; restored?: boolean }>(fn, { p_username: name, p_hash })
  } catch (e) {
    // 注册时撞名 / 登录时密码不对，云端都是 409 或 401，这里翻成作者看得懂的话
    if (e instanceof CloudError && (e.status === 401 || e.status === 409)) {
      const taken = fn === 'nf_register'
      throw new CloudError(e.status, taken ? '这个用户名已经被人用了，换一个' : '用户名或密码不对')
    }
    throw e
  }
  if (!r?.token) throw new CloudError(500, '云端没有返回登录令牌')
  const s = { baseUrl: getBaseUrl(), token: r.token }
  writeSettings(s)
  // 登录态变了：通知所有 useAuth 实例刷新侧栏 / 顶栏显示
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('nf:auth'))
  const who = r.user?.username ?? name
  try {
    localStorage.setItem(USER_KEY, who)
  } catch {
    /* 存不住就下次手打 */
  }
  return { ...s, username: who, restored: r.restored === true }
}

/** 注册：成功即登录，不用再登一次 */
export const register = (username: string, password: string) => authCall('nf_register', username, password)

/** 登录：用的是注册时的用户名和密码 */
export const signin = (username: string, password: string) => authCall('nf_signin', username, password)

/** 退出：顺手把云端那条令牌删掉，别让它一直有效 */
export async function signout(): Promise<void> {
  const s = readSettings()
  if (s) {
    try {
      await call('nf_signout', {}, s.token)
    } catch {
      /* 删不掉也无所谓，本地清掉就登不回来了 */
    }
  }
  clearSettings()
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('nf:auth'))
}
/**
 * 注销账号 = 打删除时间戳 + 清掉全部令牌，7 天内用原密码登录可撤销（见服务端 nf_signin）。
 * 必须给用户名与密码：光拿着一个登录令牌就能删号，等于设备被借走就没了。
 * 成功后清掉本机登录态；本机库与本地备份是否清理由调用方决定。
 */
export async function deleteAccount(username: string, password: string): Promise<{ purgeAfter?: string }> {
  const s = mustSettings()
  const p_hash = await hashPassword(username, password)
  try {
    const r = await rpc<{ ok: boolean; purgeAfter?: string }>(
      'nf_delete_account',
      { p_username: username.trim(), p_hash },
      s.token,
    )
    clearSettings()
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('nf:auth'))
    return { purgeAfter: r?.purgeAfter }
  } catch (e) {
    if (e instanceof CloudError && e.status === 401) {
      throw new CloudError(401, '用户名或密码不对，账号没有动')
    }
    throw e
  }
}

/* ---------------- 账号安全：资料 / 改密 / 绑邮箱 / 找回密码 ---------------- */

export interface MeInfo {
  username: string
  email: string | null
  createdAt?: string
  pwdChangedAt?: string
}

/** 当前账号在服务端的资料。邮箱是找回密码的唯一凭据，所以要能看见它有没有绑 */
export async function me(): Promise<MeInfo> {
  const s = mustSettings()
  const r = await call<MeInfo>('nf_me', {}, s.token)
  return { username: r?.username ?? lastUsername(), email: r?.email ?? null, createdAt: r?.createdAt, pwdChangedAt: r?.pwdChangedAt }
}

/** 绑定 / 换绑邮箱；传空串解绑 */
export async function bindEmail(email: string): Promise<string | null> {
  const s = mustSettings()
  try {
    const r = await call<{ email: string | null }>('nf_set_email', { p_email: email.trim() }, s.token)
    return r?.email ?? null
  } catch (e) {
    if (e instanceof CloudError && e.status === 409) throw new CloudError(409, '这个邮箱已经绑在别的账号上了')
    if (e instanceof CloudError && e.status === 400) throw new CloudError(400, '邮箱格式不对，检查一下 @ 前后')
    throw e
  }
}

/**
 * 改密码：服务端会验原密码，并把「除这台之外」的令牌全部作废。
 * 所以改完别的设备会掉线，这台不用重登 —— 界面上要说清楚。
 */
export async function changePassword(oldPw: string, newPw: string): Promise<{ revoked: number }> {
  const s = mustSettings()
  if (oldPw.length < 6) throw new CloudError(400, '原密码至少 6 位')
  if (newPw.length < 6) throw new CloudError(400, '新密码至少 6 位')
  if (oldPw === newPw) throw new CloudError(400, '新密码和原密码一样，没有改动')
  const who = lastUsername()
  const p_old = await hashPassword(who, oldPw)
  const p_new = await hashPassword(who, newPw)
  try {
    const r = await rpc<{ ok: boolean; revoked: number }>('nf_change_password', { p_old, p_new }, s.token)
    return { revoked: Number(r?.revoked ?? 0) }
  } catch (e) {
    if (e instanceof CloudError && e.status === 401) throw new CloudError(401, '原密码不对')
    throw e
  }
}

/**
 * 找回密码第一步：让服务端发验证码。
 * 不管这个用户名存不存在，返回形状都一样（防枚举）；channel=none 表示
 * 这台服务器没配邮件通道，界面上直接告诉用户「去找站长」，不让人干等。
 */
export async function askPasswordReset(username: string): Promise<{ channel: 'mail' | 'none'; code?: string }> {
  const name = username.trim()
  if (name.length < 2) throw new CloudError(400, '先填用户名')
  const r = await rpc<{ ok: boolean; channel?: 'mail' | 'none'; code?: string }>('nf_reset_ask', { p_username: name })
  return { channel: r?.channel === 'mail' ? 'mail' : 'none', code: r?.code }
}

/** 找回密码第二步：验证码 + 新密码。成功后所有旧登录都会被踢掉，包括发起这次重置的设备 */
export async function resetPassword(username: string, code: string, newPw: string): Promise<void> {
  const name = username.trim()
  if (!/^\d{6}$/.test(code.trim())) throw new CloudError(400, '验证码是 6 位数字')
  if (newPw.length < 6) throw new CloudError(400, '新密码至少 6 位')
  const p_hash = await hashPassword(name, newPw)
  try {
    await rpc('nf_reset_confirm', { p_username: name, p_code: code.trim(), p_hash })
  } catch (e) {
    if (e instanceof CloudError && e.status === 400) throw new CloudError(400, '验证码不对或已过期，重新发一次')
    throw e
  }
}

/** 注销后清掉本机 IndexedDB 与本地应用存储；离线残留一并收走 */
export async function wipeLocalData(): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    for (const t of db.tables) await t.clear()
  })
  try {
    localStorage.clear()
    sessionStorage.clear()
  } catch {
    /* 隐私模式存不住就跳过 */
  }
}

/* ---------------- 协作：邀请 / 加入 ---------------- */

export interface InviteInfo {
  code: string
  role: string
  expiresInDays: number
}

/** 生成一次性邀请码（只有所有者能生成；不是所有者时云端回 403） */
export async function createInvite(projectGid: string, role: 'editor' | 'reader'): Promise<InviteInfo> {
  const s = mustSettings()
  try {
    const r = await call<{ code: string; role: string }>('nf_invite', { p_gid: projectGid, p_role: role }, s.token)
    return { code: r.code, role: r.role, expiresInDays: 7 }
  } catch (e) {
    if (e instanceof CloudError && e.status === 403) {
      throw new CloudError(403, '只有这本书的所有者能生成邀请码；你当前不是所有者，无法邀请。')
    }
    throw e
  }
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
  const res = await call<{ rev: number; rows: RawRow[] }>(
    'nf_pull',
    { p_gid: gid, p_since: 0, p_lim: 500 },
    s.token,
  )
  const projectRow = (res.rows ?? []).find((x) => x.tbl === 'projects' && x.gid === gid && x.deleted !== true && !x.deleted_at)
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
  const r = await call<{ gid: string; title: string; role: string }>('nf_join', { p_code: code.trim().toUpperCase() }, s.token)
  const a = await adopt(r.gid)
  return { projectId: a.projectId, title: r.title || a.title, role: r.role, applied: a.applied, created: a.created }
}

export interface RemoteProject {
  gid: string
  title: string
  rev: number
  role: string
}

/** 我这个账号在云端有哪些书；顺带把每个 gid 的真实角色交给权限层，供本机 UI 收紧 */
export async function listRemoteProjects(): Promise<RemoteProject[]> {
  const s = mustSettings()
  const r = await call<{ projects: RemoteProject[] }>('nf_projects', {}, s.token)
  const list = r.projects ?? []
  applyServerRoles(list)
  return list
}

/**
 * 把「当前编辑的书」绑定到权限层：用本机项目 id 找到 gid，
 * 让 loadRole() 按这本书在云端的真实角色收紧（reader → 只读）。
 * 未登录 / 没上云 / 找不到 gid 时传 null，权限层回到本机自切，不误伤单机用法。
 */
export async function syncActiveRole(projectId: ID | null | undefined): Promise<void> {
  if (projectId == null || !readSettings()) {
    setActiveGid(null)
    return
  }
  const p = await db.projects.get(projectId)
  setActiveGid(p?.gid ?? null)
}

export interface RestoreFailure {
  gid: string
  title: string
  reason: string
}

export interface RestoreResult {
  /** 云端一共几本 */
  total: number
  /** 这次新落地到本机的本数 */
  created: number
  /** 一共应用了多少行 */
  applied: number
  /** 拉失败的书：一本坏书不能让后面的书都拉不回来 */
  failed: RestoreFailure[]
}

/**
 * 登录之后的「把账号里的书搬回这台电脑」：
 * 本地没有的整本落地，本地已有的只拉增量。
 * 逐本兜底：单本失败只记进 failed，继续拉剩下的书。
 */
export async function restoreAll(): Promise<RestoreResult> {
  const list = await listRemoteProjects()
  let created = 0
  let applied = 0
  const failed: RestoreFailure[] = []
  for (const p of list) {
    try {
      const local = await db.projects.where('gid').equals(p.gid).first()
      if (local?.id != null) {
        const r = await pullProject(local.id)
        applied += r.applied
        continue
      }
      const a = await adopt(p.gid)
      if (a.created) created += 1
      applied += a.applied
    } catch (e) {
      failed.push({
        gid: p.gid,
        title: p.title || '（未命名）',
        reason: e instanceof Error && e.message ? e.message : '未知错误',
      })
    }
  }
  return { total: list.length, created, applied, failed }
}



