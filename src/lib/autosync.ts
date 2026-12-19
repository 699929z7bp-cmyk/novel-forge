/**
 * 云端为准的自动同步。
 *
 * 目标只有一个：作者不该知道「同步」是个动作。
 *  - 建一本书 → 自动登记到云端（占住 gid）
 *  - 改一个字 → 1.2 秒后自动推上去
 *  - 打开页面 / 切回窗口 / 网络恢复 → 自动把云端的改动拉下来
 *  - 每 90 秒兜一次底，免得长时间挂着一个窗口漏推
 *
 * 跟 sync.ts 的分工：那边是「一次推拉的原子动作」，这边只负责什么时候该推、推哪本、失败了怎么退。
 */
import { db } from '../db/db'
import { CloudError } from './cloud'
import { ROLE_PROMOTED_EVENT } from './permission'
import { onChange } from './outbox'
import { linkProject, pullProject, pushProject, pushPendingDeletes, readSettings, restoreAll, lastUsername, type MergeNote } from './sync'
import type { ID, Project } from '../db/types'

export type SyncPhase = 'off' | 'syncing' | 'idle' | 'offline'

export interface AutoSyncState {
  phase: SyncPhase
  /** 最后一次成功跑完的时刻 */
  at: number
  /** 这次失败的原因（人话） */
  error?: string
  /** 本轮推送被云端新版本顶掉的字段清单（冲突可见化）；无冲突时为空 */
  merges: MergeNote[]
  /** 本轮被云端墓碑挡下的旧稿条数 */
  blocked: number
  /** 拉取到了上限还没拉完的书本数（大书一页页拉，一次拉不完） */
  truncated: number
}

let state: AutoSyncState = { phase: 'off', at: 0, merges: [], blocked: 0, truncated: 0 }
const listeners = new Set<(s: AutoSyncState) => void>()

export function getSyncState(): AutoSyncState {
  return state
}

/** 订阅同步状态：侧栏那行小字和总览的角标都读它 */
export function subscribeSync(fn: (s: AutoSyncState) => void): () => void {
  listeners.add(fn)
  fn(state)
  return () => {
    listeners.delete(fn)
  }
}

function set(patch: Partial<AutoSyncState>): void {
  state = { ...state, ...patch }
  for (const fn of listeners) fn(state)
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('nf:syncstate', { detail: state }))
}

/* ---------------- 这本书归不归我 ---------------- */

const LINK_KEY = 'nf:linked-gids'

/** 「账号|gid|gid…」：记已经确认过归属的 gid，省掉每次同步都去撞一次 nf_project_create */
function linkedSet(): string {
  try {
    const who = lastUsername()
    const cur = localStorage.getItem(LINK_KEY) ?? ''
    if (!cur.startsWith(who + '|')) return who + '|'
    return cur
  } catch {
    return lastUsername() + '|'
  }
}

function isLinked(gid: string): boolean {
  return linkedSet().split('|').includes(gid)
}

function markLinked(gid: string): void {
  try {
    const base = linkedSet()
    if (base.split('|').includes(gid)) return
    localStorage.setItem(LINK_KEY, base + gid + '|')
  } catch {
    /* 存不住就下次再问一次，不影响正确性 */
  }
}

/** 云端回话说这本书不归当前账号（别人的书、或者被转走了）：这一段就不再试它 */
const denied = new Set<string>()

async function ensureLinked(p: Project): Promise<ID | null> {
  if (p.id == null || !p.gid) return null
  if (denied.has(p.gid)) return null
  if (isLinked(p.gid)) return p.id
  try {
    await linkProject(p.id)
  } catch (e) {
    if (e instanceof CloudError && e.status === 409) {
      // 已经存在：可能是自己的（另一台设备建的），也可能是别人的 —— 推的时候云端会判
      markLinked(p.gid)
      return p.id
    }
    if (e instanceof CloudError && (e.status === 401 || e.status === 403)) {
      denied.add(p.gid)
      return null
    }
    throw e
  }
  markLinked(p.gid)
  return p.id
}

/* ---------------- 跑一轮 ---------------- */

let running = false
let again = false
let timer: ReturnType<typeof setTimeout> | null = null
let started = false
let lastPullAt = 0
/** 网关临时抽风也可能回 401：连续两轮才认作登录过期，别一轮就把作者踢去登录页 */
let authFailures = 0

const PULL_EVERY_MS = 90_000

async function runOnce(pullAll: boolean): Promise<void> {
  if (running) {
    again = true
    return
  }
  if (!readSettings()) {
    set({ phase: 'off', error: undefined, merges: [], blocked: 0, truncated: 0 })
    return
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    set({ phase: 'offline', error: '没有网络，改动先攒着', merges: [], blocked: 0, truncated: 0 })
    return
  }
  running = true
  set({ phase: 'syncing', error: undefined })
  try {
    // 删掉的整本书也要把墓碑推上去（项目行没了，pushProject 找不到它）
    await pushPendingDeletes()
    const projects = await db.projects.toArray()
    const merges: MergeNote[] = []
    let blocked = 0
    let truncated = 0
    let deniedThisRound = 0
    for (const p of projects) {
      try {
        const id = await ensureLinked(p)
        if (id == null) continue
        const pr = await pushProject(id)
        merges.push(...pr.merges)
        blocked += pr.blocked
        if (pullAll) {
          const pull = await pullProject(id)
          if (pull.truncated) truncated += 1
        }
      } catch (e) {
        // 这本书在云端属于别人：记下来别再撞，别让它一条 403 拖垮整轮同步
        if (e instanceof CloudError && p.gid && (e.status === 403 || /owner/i.test(e.message))) {
          denied.add(p.gid)
          deniedThisRound += 1
          continue
        }
        throw e
      }
    }
    lastPullAt = pullAll ? Date.now() : lastPullAt
    authFailures = 0
    set({
      phase: 'idle',
      at: Date.now(),
      // 本机「视角」不代表真实权限：把 403 说成人话，别让作者改半天才发现推不上去
      error: deniedThisRound
        ? `${deniedThisRound} 本书云端不给上传（换过账号，或真实角色不是作者）；本机视角不代表真实权限，改动仍在本机`
        : undefined,
      merges,
      blocked,
      truncated,
    })
  } catch (e) {
    /* 网络类失败不打扰作者：侧栏那行小字自己会沉下去，等下次焦点或 90 秒后重试 */
    const clear = { merges: [] as MergeNote[], blocked: 0, truncated: 0 }
    if (e instanceof CloudError && e.status === 401) {
      authFailures += 1
      if (authFailures >= 2) set({ phase: 'off', error: '登录已过期，重新登录一次', ...clear })
      else set({ phase: 'idle', error: '登录状态暂时没确认，下一轮再试；改动仍在本机', ...clear })
    } else if (e instanceof CloudError && e.status === 0) {
      set({ phase: 'offline', error: '连不上服务器，改动先攒在本机；可在「云端与协作」里检查服务器状态', ...clear })
    } else if (e instanceof CloudError && (e.status === 403 || /owner/i.test(e.message))) {
      // 云端拒绝了：说人话，不甩英文；本机视角不等于真实权限
      set({ phase: 'idle', error: '这本书云端不给上传（真实角色不是作者或换过账号），改动仍在本机；到「协作与权限」看真实角色', ...clear })
    } else {
      set({ phase: 'idle', error: e instanceof Error ? e.message : '同步失败', ...clear })
    }
  } finally {
    running = false
    if (again) {
      again = false
      schedule(300)
    }
  }
}

/** 攒一下再跑：连着打十几个字不该触发十几次请求 */
export function schedule(delay = 1200, pullAll?: boolean): void {
  const wantPull = pullAll ?? Date.now() - lastPullAt > PULL_EVERY_MS
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    timer = null
    void runOnce(wantPull)
  }, delay)
}

/** 登录页刚登进去时手动催一次（此时 AuthPage 已经 restoreAll 过，这里只补推本机遗留的书） */
export function syncNow(): void {
  schedule(0, true)
}

async function boot(): Promise<void> {
  if (!readSettings()) {
    set({ phase: 'off' })
    return
  }
  set({ phase: 'syncing' })
  try {
    // 先把账号里、本机还没有的书落地（换电脑登录就靠这一步）
    await restoreAll()
  } catch {
    /* 离线或令牌过期：下面那一轮会重新报状态 */
  }
  schedule(300, true)
}

/** 挂上自动同步；重复调用无副作用 */
export function startAutoSync(): void {
  if (started || typeof window === 'undefined') return
  started = true
  onChange(() => schedule())
  const wake = () => schedule(0, true)
  window.addEventListener('focus', wake)
  window.addEventListener('online', wake)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') wake()
  })
  window.addEventListener('offline', () => set({ phase: 'offline', error: '没有网络，改动先攒着', truncated: 0 }))
  /* 云端把某本书从只读提到可写后，之前记下的「这本不归我」就过期了。
     用专用事件而不是 nf:role：后者每次拉列表/切视角都发，监听它重试会自我循环。 */
  window.addEventListener(ROLE_PROMOTED_EVENT, (ev) => {
    const gids = (ev as CustomEvent<string[]>).detail
    if (!Array.isArray(gids) || !gids.length) return
    let freed = false
    for (const gid of gids) {
      if (denied.delete(gid)) freed = true
    }
    if (freed) schedule(0, true)
  })
  window.setInterval(() => schedule(0, true), PULL_EVERY_MS)
  void boot()
}
