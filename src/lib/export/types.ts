/** 导出层的公共入参：正文页只负责挑章节，格式细节都在各 builder 里 */

export interface ExportChapter {
  /** 章号（保留原始 index，删过章也不会错位） */
  num: number
  title: string
  text: string
}

export interface ExportMeta {
  title: string
  author: string
}

export type ExportFormat = 'txt' | 'md' | 'docx' | 'epub' | 'html'

export interface BuiltFile {
  name: string
  bytes: Uint8Array
  mime: string
}
