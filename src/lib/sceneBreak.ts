/**
 * 章内场景分隔：在光标处插入一个空行 + 分隔线 + 空行。
 *
 * 长篇里一场戏结束、另一场开始的视觉断点。用纯文本分隔线（而不是富文本），
 * 因此和「字符串即全文」的 textarea 数据模型、导出、字数统计都天然兼容。
 */
export const SCENE_BREAK = '———'

/**
 * 把场景分隔线插到 caret 位置，返回新文本与新光标位置。
 * 前后各补一个换行，但避免和已有空行叠成三四行——已经空着就不重复加。
 */
export function insertSceneBreak(
  text: string,
  caret: number,
): { text: string; caret: number } {
  const at = Math.max(0, Math.min(caret, text.length))
  const before = text.slice(0, at)
  const after = text.slice(at)
  // 光标前面已有连续空行就不再补前导换行，后面同理
  const lead = /(?:^|\n)\s*$/.test(before) ? '' : '\n\n'
  const tail = /^\s*(?:\n|$)/.test(after) ? '' : '\n\n'
  const insert = `${lead}${SCENE_BREAK}${tail}`
  const nextCaret = at + lead.length + SCENE_BREAK.length
  return { text: before + insert + after, caret: nextCaret }
}
