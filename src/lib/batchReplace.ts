import { db } from '../db/db'
import type { ChapterRow, ID } from '../db/types'
import { countHits, replaceAllIn } from './replaceText'
import { takeSnapshot } from './snapshots'

/**
 * 跨章的查找替换（第 8 批 8-2：本章 / 本卷 / 全书）。
 *
 * 三条设计取舍，都是为了「改错了能整批退回来」：
 *
 * 1. **不用一个长事务**。清单原写「每 50 章一个事务」，但 `snapshotChapter` 自己也要开事务，
 *    在 Dexie 里外层 rw 事务握着 chapters 的写锁时，内层再开同一个表的事务会排队等外层结束，
 *    而外层又在等内层 —— 直接死锁。所以改成「一章一个事务」：每章的「留底 + 改正文」
 *    依然是一次原子写的语义（先留底再改，中间失败只剩一份没用上的留底，正文不动）。
 *    这样中途断电/崩溃也不会留下半章状态，重跑一遍即可续做。
 *
 * 2. **每章先留「批量替换前」**。它进的是危险桶，不限量、不压频次，事后能一条一条退。
 *
 * 3. **不动 status / writtenAt**。批量替换不是「今天写了 1500 章」，
 *    把规划章全刷成写作中、把今日字数刷成几十万，比替换本身更有害。
 *
 * 先扫一遍再动手：作者点「开始」之前必须看到「多少章、多少处」这两个真数字。
 */
const CHUNK = 50

export interface BatchHooks {
  onProgress?: (p: { phase: 'scan' | 'run'; done: number; total: number; hits: number; chapters: number }) => void
  shouldCancel?: () => boolean
}

export interface ScanResult {
  hits: number
  chapters: number
  canceled: boolean
}

export interface BatchEntry {
  chapterId: ID
  snapId: ID
}

export interface BatchResult extends ScanResult {
  failed: number
  /** 每章留底那一条的 id：撤销要按 id 找，不靠时间戳猜 */
  taken: BatchEntry[]
}

/** 只扫不写：算「几章、几处」 */
export async function scanReplace(ids: ReadonlyArray<ID>, term: string, hooks: BatchHooks = {}): Promise<ScanResult> {
  if (!term || !ids.length) return { hits: 0, chapters: 0, canceled: false }
  let hits = 0
  let chapters = 0
  let done = 0
  for (let i = 0; i < ids.length; i += CHUNK) {
    const slice = ids.slice(i, i + CHUNK) as ID[]
    const rows = (await db.chapters.bulkGet(slice)).filter(Boolean) as ChapterRow[]
    for (const r of rows) {
      const n = countHits(r.content ?? '', term)
      if (n) {
        hits += n
        chapters += 1
      }
    }
    done += slice.length
    hooks.onProgress?.({ phase: 'scan', done, total: ids.length, hits, chapters })
    if (hooks.shouldCancel?.()) return { hits, chapters, canceled: true }
  }
  return { hits, chapters, canceled: false }
}

/** 真替换：逐章留底 + 改正文 */
export async function applyReplace(
  ids: ReadonlyArray<ID>,
  term: string,
  rep: string,
  hooks: BatchHooks = {},
): Promise<BatchResult> {
  const out: BatchResult = { hits: 0, chapters: 0, canceled: false, failed: 0, taken: [] }
  if (!term || !ids.length) return out
  let done = 0
  for (let i = 0; i < ids.length; i += CHUNK) {
    const slice = ids.slice(i, i + CHUNK) as ID[]
    for (const id of slice) {
      if (hooks.shouldCancel?.()) return { ...out, canceled: true }
      const row = await db.chapters.get(id)
      if (row?.content) {
        const res = replaceAllIn(row.content, term, rep)
        if (res.count) {
          try {
            // 留底先于改写：宁可留一条没派上用场的快照，也不能改完没有退路
            const snap = await takeSnapshot(row, row.content, '批量替换前')
            await db.chapters.update(id, { content: res.text, updatedAt: Date.now() })
            out.hits += res.count
            out.chapters += 1
            if (snap?.id != null) out.taken.push({ chapterId: id, snapId: snap.id })
          } catch {
            out.failed += 1
          }
        }
      }
      done += 1
      hooks.onProgress?.({ phase: 'run', done, total: ids.length, hits: out.hits, chapters: out.chapters })
    }
  }
  return out
}

/**
 * 把这一批改动整批退回替换前。
 * 退之前给「现在这一版」也留一份 `恢复前`，否则作者在替换后又写了两句，撤销会把那两句一起吃掉。
 */
export async function revertReplace(entries: ReadonlyArray<BatchEntry>): Promise<{ restored: number; failed: number }> {
  let restored = 0
  let failed = 0
  for (const e of entries) {
    try {
      const snap = await db.snapshots.get(e.snapId)
      const row = await db.chapters.get(e.chapterId)
      if (!snap || !row || snap.chapterId !== e.chapterId) {
        failed += 1
        continue
      }
      if ((row.content ?? '') !== snap.content) {
        await takeSnapshot(row, row.content ?? '', '恢复前')
        await db.chapters.update(e.chapterId, { content: snap.content, updatedAt: Date.now() })
        restored += 1
      }
    } catch {
      failed += 1
    }
  }
  return { restored, failed }
}
