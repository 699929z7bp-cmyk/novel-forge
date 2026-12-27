/**
 * 随查栏里的「素材」卡：写到一半卡住，能就地搜到一条能用的，插进光标。
 *
 * 为什么放在正文页而不只放素材页：
 * 素材页是「找灵感」，正文页是「正在写、当场要一句景物或一句台词」。
 * 后者每多一次切页、复制、粘贴，作者就多一分不写了。
 *
 * 取数、搜索、插入判定都在 MaterialPicker 里；这里只负责「插到正文页的哪里」。
 */
import { MaterialPicker } from './MaterialPicker'

export function MaterialAside({
  projectId,
  chapterIndex,
  onInsert,
}: {
  projectId: number
  chapterIndex: number
  /** 把段落块插到光标。由正文页实现，卡片只给文本 */
  onInsert: (block: string, where: 'caret' | 'end') => void
}) {
  return (
    <MaterialPicker
      projectId={projectId}
      note={`插到第 ${chapterIndex} 章光标处`}
      onInsert={(block) => onInsert(block, 'caret')}
      /* 正文页默认只看本病素材：内置库 6083 条 AI 提示词骨架不是写正文时该翻的东西，
         但也不能断掉这条路，所以留一条外链去素材库（批次 C） */
      mineOnly
      libraryHref="/materials"
    />
  )
}
