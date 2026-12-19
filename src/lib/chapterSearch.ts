/**
 * 目录搜索框的关键词归一。
 * 作者会写「12」「第12章」「12章」，都该命中第 12 章；搜索框不该要求特定写法。
 */
export function chapterQuery(raw: string): string {
  return raw.trim().toLowerCase().replace(/^(?:第\s*)?(\d+)\s*章$/, '$1')
}
