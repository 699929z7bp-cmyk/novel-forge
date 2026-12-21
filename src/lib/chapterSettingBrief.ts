import { db } from '../db/db'
import type { ID, PowerTier, VolumeRow } from '../db/types'
import { ensureSettingRefs, type RefSourceTable } from './settingIndex'
import { REF_ORDER } from './refSources'
import { chapterVolume } from './volumes'

/**
 * 细纲页的「本章设定清单」（U-2）。
 *
 * 为什么这件事值得做：设定页和正文页之间原本没有回头路 ——
 * 作者写着「第 37 章」，脑子里要记「这一章该让破钟第一次响、该进筑基」，
 * 而这两条恰好都写在设定里，却只有正文写完、跑一遍索引才看得见。
 * 所以这里把索引倒过来读：**先看这一章已经提到谁，再看这一章该提到谁却没提**。
 *
 * 两条纪律：
 *   1. 只报「作者自己在设定里写下的承诺」（金手指的首次使用章、等级的解锁卷），
 *      不猜剧情、不评价好坏 —— 和自检一个口径。
 *   2. 索引没建好时不许装作「本章什么都没提」：那是假警，比不报更坏。
 */

/**
 * 展示顺序与名字都从 refSources 注册表来（第 10 批 #13）：
 * 三张表（标签 / 顺序 / 跳哪栏）以前在这里各写一遍，加来源要改三处。
 */
export const BRIEF_ORDER: readonly RefSourceTable[] = REF_ORDER

export interface ChapterSettingHit {
  table: RefSourceTable
  id: ID
  name: string
  count: number
}

export interface ChapterSettingBrief {
  hits: ChapterSettingHit[]
  /** 提到几处（次数总和） */
  total: number
  /** 该提到却没提（作者自己写下的承诺） */
  gaps: string[]
  /** 索引是否可用：false 时 hits 为空不代表没提 */
  built: boolean
  /** 本章有没有正文 */
  hasText: boolean
}

/**
 * 读一章的设定清单。
 *
 * 索引是整本重建的本机派生表：正常路径只按 `chapterId` 取几行，几十毫秒；
 * 只有第一次（表空）才等一次重建 —— 宁可慢这一下，也不能给出「什么都没提」的假空态。
 */
export async function chapterSettingBrief(
  projectId: ID,
  chapter: { id?: ID; index: number },
  volumes: VolumeRow[] = [],
): Promise<ChapterSettingBrief> {
  const empty: ChapterSettingBrief = { hits: [], total: 0, gaps: [], built: true, hasText: false }
  if (!projectId || chapter.id == null) return { ...empty, built: false }

  const row = await db.chapters.get(chapter.id)
  const hasText = Boolean((row?.content ?? '').trim())

  let refs = await db.settingRefs.where('chapterId').equals(chapter.id).toArray()
  if (!refs.length && hasText) {
    // 表可能是空的（从没建过）或脏了（刚改过设定名）：重建一次再看，避免假空态
    await ensureSettingRefs(projectId)
    refs = await db.settingRefs.where('chapterId').equals(chapter.id).toArray()
  }

  const hits: ChapterSettingHit[] = refs
    .map((r) => ({ table: r.sourceTable as RefSourceTable, id: r.sourceId, name: r.sourceName, count: r.count }))
    .filter((h) => BRIEF_ORDER.includes(h.table))
    .sort((a, b) => {
      const t = BRIEF_ORDER.indexOf(a.table) - BRIEF_ORDER.indexOf(b.table)
      return t !== 0 ? t : b.count - a.count
    })

  const total = hits.reduce((n, h) => n + h.count, 0)
  const seen = new Set(hits.map((h) => `${h.table}:${h.id}`))
  const gaps: string[] = []

  if (hasText) {
    // 1) 金手指：作者自己标了「本章第一次用」，正文却没出现这个名字
    const gfs = await db.goldenFingers.where('projectId').equals(projectId).toArray()
    for (const g of gfs) {
      if (g.awakeningChapter == null || g.awakeningChapter !== chapter.index) continue
      if (seen.has(`goldenFingers:${g.id}`)) continue
      const nm = (g.name ?? '').trim()
      if (!nm) continue
      gaps.push(`金手指「${nm}」标了第 ${chapter.index} 章第一次用，这一章正文里没提到它`)
    }

    // 2) 力量体系：本卷解锁的等级，正文里没提
    const vol = volumes.length ? chapterVolume(volumes, chapter.index) : undefined
    const volIndex = vol?.index ?? null
    if (volIndex != null) {
      const ps = await db.powerSystems.where('projectId').equals(projectId).first()
      const tiers = (ps?.tiers ?? []) as PowerTier[]
      for (const t of tiers) {
        if (t.revealVolume == null || t.revealVolume !== volIndex) continue
        const nm = (t.name ?? '').trim()
        if (!nm) continue
        if (hits.some((h) => h.name.trim() === nm)) continue
        gaps.push(`第 ${volIndex} 卷解锁的等级「${nm}」，这一章正文里没提到`)
      }
    }
  }

  return { hits, total, gaps, built: true, hasText }
}
