import type { ChapterRow, VolumeRow } from '../db/types'

/**
 * 章属于哪一卷：按卷上填的 [起始章, 结束章] 区间判断，含两端。
 * 没填区间的卷不认领任何章 —— 宁可不分卷，也不猜。
 */
export function chapterVolume(volumes: VolumeRow[], index: number): VolumeRow | undefined {
  return volumes.find(
    (v) => v.fromChapter != null && v.toChapter != null && index >= v.fromChapter && index <= v.toChapter,
  )
}

export interface VolumeGroup {
  /** 未分卷的那组没有 volume */
  volume?: VolumeRow
  chapters: ChapterRow[]
}

/** 按卷分组；区间之外和没标区间的章统一进最后一组「未分卷」 */
export function groupByVolume(chapters: ChapterRow[], volumes: VolumeRow[]): VolumeGroup[] {
  const sorted = [...chapters].sort((a, b) => a.index - b.index)
  const groups: VolumeGroup[] = []
  for (const v of [...volumes].sort((a, b) => a.index - b.index)) {
    if (v.fromChapter == null || v.toChapter == null) continue
    const from = v.fromChapter
    const to = v.toChapter
    groups.push({ volume: v, chapters: sorted.filter((c) => c.index >= from && c.index <= to) })
  }
  const claimed = new Set(groups.flatMap((g) => g.chapters.map((c) => c.id)))
  const rest = sorted.filter((c) => !claimed.has(c.id))
  if (rest.length) groups.push({ chapters: rest })
  return groups
}

export function volumeLabel(v: VolumeRow): string {
  return `第 ${v.index} 卷${v.title ? ' · ' + v.title : ''}`
}

/** 「第 1–30 章」/「还没标章范围」 */
export function volumeRange(v: VolumeRow): string {
  return v.fromChapter != null && v.toChapter != null ? `第 ${v.fromChapter}–${v.toChapter} 章` : '还没标章范围'
}
