import type { ChapterRow, VolumeRow } from '../db/types'
import { groupByVolume, volumeLabel } from './volumes'

/**
 * 分组查看：只有「按卷」一种。
 *
 * 早年还有按支线 / 按视角分组，但全库没有任何一处 UI 能写入这两列，
 * 打开永远是「未标注」一组——空转的控件比没有更糟，删掉。
 * 数据列（chapter.sideLine / viewpoint）保留，导入与克隆仍在写。
 */
export interface ChapterGroup {
  /** 按卷分组时带上所属卷 */
  volume?: VolumeRow
  /** 组标题：卷名，未分卷给兜底文案 */
  label: string
  chapters: ChapterRow[]
}

export function groupChapters(chapters: ChapterRow[], volumes: VolumeRow[]): ChapterGroup[] {
  return groupByVolume(chapters, volumes).map((g) => ({
    volume: g.volume,
    label: g.volume ? volumeLabel(g.volume) : '未分卷',
    chapters: g.chapters,
  }))
}
