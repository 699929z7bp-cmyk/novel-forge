import { db } from '../db/db'
import type { ID } from '../db/types'

/**
 * 调整章节顺序。
 *
 * 章号（chapters.index）不是「这一章排第几」这么简单，它是全库唯一的跨表锚：
 *   - volumes.fromChapter / toChapter（按区间认领章）
 *   - foreshadows.plantChapter / planChapter（第几章埋、第几章收）
 *   - retention.chapterNo（第几章的追读）
 *   - characters.firstChapter（人物首次出场）
 *   - timeline.chapter（年表节点在哪章交代）
 *   - materials.chapterRef（素材引用到哪一章）
 * 名词表的「首现章」自 v21 起不再存字段，由正文引用索引现算，所以这里不用搬。
 * 所以重排不能只改 chapters —— 必须在同一个事务里把上面这些引用一起搬过去，
 * 否则一次拖动就会让「第 12 章埋的伏笔」挂到别的章上，而界面上看不出任何异常。
 */

export interface ReorderResult {
  /** 章号真的变了的章数（0 = 顺序没动，什么都没写） */
  moved: number
  /** 需要人看一眼的事（目前只有「卷区间被迫重叠」） */
  warnings: string[]
}

export async function reorderChapters(projectId: ID, orderedIds: ID[]): Promise<ReorderResult> {
  return db.transaction(
    'rw',
    [
      db.chapters,
      db.foreshadows,
      db.retention,
      db.characters,
      db.terms,
      db.timeline,
      db.materials,
      db.volumes,
      db.snapshots,
    ],
    async () => {
      const chapters = await db.chapters.where('projectId').equals(projectId).toArray()
      if (chapters.length < 2) return { moved: 0, warnings: [] }

      const byId = new Map<ID, (typeof chapters)[number]>()
      chapters.forEach((c) => {
        if (c.id != null) byId.set(c.id, c)
      })

      // 只认属于这个项目的 id；调用方没提到的章（比如别的标签页刚加进来的）按原章号垫在后面
      const seen = new Set<ID>()
      const ordered: ID[] = []
      for (const id of orderedIds) {
        if (seen.has(id) || !byId.has(id)) continue
        seen.add(id)
        ordered.push(id)
      }
      chapters
        .filter((c) => c.id != null && !seen.has(c.id))
        .sort((a, b) => a.index - b.index)
        .forEach((c) => ordered.push(c.id!))

      /** 旧章号 → 新章号 */
      const nextIndex = new Map<ID, number>()
      ordered.forEach((id, i) => nextIndex.set(id, i + 1))

      const map = new Map<number, number>()
      let moved = 0
      for (const [id, c] of byId) {
        const next = nextIndex.get(id)!
        if (next !== c.index) moved += 1
        map.set(c.index, next)
      }
      if (moved === 0) return { moved: 0, warnings: [] }

      // 认不出的章号（比如那一章已经被删掉）原样留着，别把用户填过的数字抹成空
      const remap = (n: number | null): number | null => {
        if (n == null) return null
        return map.get(n) ?? n
      }

      const volumes = await db.volumes.where('projectId').equals(projectId).toArray()
      /** 卷是「章号区间」，重排后同一个区间会圈到别的章 —— 按「原来归它的那批章」重算 min..max */
      const volumeNext = new Map<ID, { from: number; to: number }>()
      for (const v of volumes) {
        if (v.id == null || v.fromChapter == null || v.toChapter == null) continue
        const claimed = chapters.filter(
          (c) => c.index >= Number(v.fromChapter) && c.index <= Number(v.toChapter),
        )
        if (!claimed.length) continue
        const nums = claimed.map((c) => nextIndex.get(c.id!)!).sort((a, b) => a - b)
        volumeNext.set(v.id, { from: nums[0], to: nums[nums.length - 1] })
      }

      const stamp = Date.now()

      for (const [id, next] of nextIndex) {
        if (byId.get(id)!.index !== next) await db.chapters.update(id, { index: next, updatedAt: stamp })
      }

      for (const f of await db.foreshadows.where('projectId').equals(projectId).toArray()) {
        const plantChapter = remap(f.plantChapter)
        const planChapter = remap(f.planChapter)
        if (plantChapter === f.plantChapter && planChapter === f.planChapter) continue
        await db.foreshadows.update(f.id!, { plantChapter, planChapter, updatedAt: stamp })
      }

      for (const r of await db.retention.where('projectId').equals(projectId).toArray()) {
        const chapterNo = remap(r.chapterNo)
        if (chapterNo == null || chapterNo === r.chapterNo) continue
        await db.retention.update(r.id!, { chapterNo, updatedAt: stamp })
      }

      for (const c of await db.characters.where('projectId').equals(projectId).toArray()) {
        const firstChapter = remap(c.firstChapter)
        if (firstChapter === c.firstChapter) continue
        await db.characters.update(c.id!, { firstChapter, updatedAt: stamp })
      }

      // 名词的「首现章」v21 起由正文索引算，不再有存储字段要重排

      for (const x of await db.timeline.where('projectId').equals(projectId).toArray()) {
        const chapter = remap(x.chapter)
        if (chapter === x.chapter) continue
        await db.timeline.update(x.id!, { chapter, updatedAt: stamp })
      }

      // 素材的引用章：跟年表一样跟着搬，重排后「跳到第 N 章」才不会指错
      for (const m of await db.materials.where('projectId').equals(projectId).toArray()) {
        const chapterRef = remap(m.chapterRef)
        if (chapterRef === m.chapterRef) continue
        await db.materials.update(m.id!, { chapterRef, updatedAt: stamp })
      }

      // 快照上的章号只用于展示（「第 3 章 · 12:40 那一版」），跟着搬一下就行
      for (const s of await db.snapshots.where('projectId').equals(projectId).toArray()) {
        const index = map.get(s.index)
        if (index == null || index === s.index) continue
        await db.snapshots.update(s.id!, { index })
      }

      for (const v of volumes) {
        const next = v.id != null ? volumeNext.get(v.id) : undefined
        if (!next) continue
        if (next.from === v.fromChapter && next.to === v.toChapter) continue
        await db.volumes.update(v.id!, { fromChapter: next.from, toChapter: next.to, updatedAt: stamp })
      }

      // 区间只能表达「连续的几章」，重排把章打散之后，某一卷的 min..max 可能盖住别卷的章。
      // 这里不擅自再改一遍（那会越改越乱），只把事实说出来，让人到 ⑤ 大纲自己收。
      const warnings: string[] = []
      const ranged = volumes
        .map((v) => {
          const next = v.id != null ? volumeNext.get(v.id) : undefined
          return next ? { index: v.index, from: next.from, to: next.to } : null
        })
        .filter((x): x is { index: number; from: number; to: number } => !!x)
        .sort((a, b) => a.from - b.from)
      for (let i = 1; i < ranged.length; i++) {
        if (ranged[i].from <= ranged[i - 1].to) {
          warnings.push(
            `第 ${ranged[i - 1].index} 卷与第 ${ranged[i].index} 卷的章区间现在有重叠，去 ⑤ 大纲核对一下`,
          )
        }
      }

      return { moved, warnings }
    },
  )
}