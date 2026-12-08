import { useSyncExternalStore } from 'react'
import { db } from '../db/db'
import { countWords } from './rules'

/**
 * 每本书的字数账本。
 *
 * 为什么不用 useLiveQuery 现算：侧栏那个「已写 X 字」原来每次保存都把整本
 * 章节正文读一遍再逐字重算。2000 章的书一次就是 6.8MB，打字时每次落库都摊一次，
 * 主线程被拉着做无用功。这里改成「首次扫一遍 + 之后按增量记账」：
 * 读库只在进书时发生一次，写入时用 Dexie 钩子把增量加上去。
 */

type Entry = { words: number; seeded: boolean }

const entries = new Map<number, Entry>()
const listeners = new Set<() => void>()
let installed = false

function bump() {
  for (const l of listeners) l()
}

/**
 * 同一个库可能同时开着两个窗口（比如一个写正文、一个盯总览）。
 * 只在自己进程里记账的话，另一页的字数会停在打开那一刻，越写差越多。
 * 用 BroadcastChannel 把增量播出去：收到的一方照同样的增量加上去，不动库。
 */
const CHANNEL = 'nf:word-tally'
let chan: BroadcastChannel | null | undefined

function channel(): BroadcastChannel | null {
  if (chan !== undefined) return chan
  try {
    chan = typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHANNEL) : null
    // Node 里这个通道会把事件循环挂住（浏览器没这问题），测试和脚本要能自己退出
    ;(chan as unknown as { unref?: () => void } | null)?.unref?.()
    chan?.addEventListener('message', (e: MessageEvent) => {
      const m = e.data as { pid?: number; delta?: number; reset?: boolean } | null
      if (!m) return
      if (m.reset) {
        if (m.pid == null) entries.clear()
        else entries.delete(m.pid)
        bump()
        return
      }
      if (m.pid == null || !m.delta) return
      const e2 = entries.get(m.pid)
      if (!e2 || !e2.seeded) return // 自己还没扫过，等 seed 一次算准，别叠
      e2.words += m.delta
      bump()
    })
  } catch {
    chan = null // 老环境没有 BroadcastChannel 就退回单页行为
  }
  return chan
}

/** 只有整本扫过之后，增量才可信；没扫过就先不记，交给 seed 一次算准 */
function adjust(pid: number | undefined, delta: number) {
  if (pid == null || !delta) return
  const e = entries.get(pid)
  if (!e || !e.seeded) return
  e.words += delta
  channel()?.postMessage({ pid, delta })
  bump()
}

function install() {
  if (installed) return
  installed = true
  channel() // 先建通道：只读窗口（开着总览不写字）也要能收到别的窗口的增量
  db.chapters.hook('creating', (_pk, obj) => {
    const row = obj as { projectId?: number; content?: string }
    adjust(row.projectId, countWords(row.content))
  })
  db.chapters.hook('updating', (mods, _pk, obj) => {
    const old = obj as { projectId?: number; content?: string }
    const next = (mods as { content?: string }).content
    if (next === undefined) return // 只改了标题之类，字数没动
    adjust(old.projectId, countWords(next) - countWords(old.content))
  })
  db.chapters.hook('deleting', (_pk, obj) => {
    const row = obj as { projectId?: number; content?: string }
    adjust(row.projectId, -countWords(row.content))
  })
}

/** 进书时调一次：整本读一遍，之后的写都走增量 */
export async function seedWordTally(pid: number): Promise<void> {
  install()
  const e = entries.get(pid)
  if (e?.seeded) return
  const entry: Entry = e ?? { words: 0, seeded: false }
  entries.set(pid, entry)
  await db.chapters
    .where('projectId')
    .equals(pid)
    .toArray()
    .then((rows) => {
      entry.words = rows.reduce((s, c) => s + countWords(c.content), 0)
      entry.seeded = true
      bump()
    })
    .catch(() => {
      // 读失败就退回「按 0 算」，至少不把界面卡住
      entry.seeded = true
      bump()
    })
}

/** 整库替换（导入备份、从云端整本覆盖）之后必须清账，否则旧数会和新增量叠在一起 */
export function resetWordTally(pid?: number) {
  if (pid == null) entries.clear()
  else entries.delete(pid)
  channel()?.postMessage({ pid: pid ?? null, reset: true })
  bump()
}

/** 给测试和调试用：直接读当前账本数字，不经过 React */
export function readWordTally(pid: number): number {
  return entries.get(pid)?.words ?? 0
}

export function useProjectWords(pid: number | null | undefined): number {
  const words = useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => {
        listeners.delete(cb)
      }
    },
    () => (pid == null ? 0 : (entries.get(pid)?.words ?? 0)),
  )
  return words
}
