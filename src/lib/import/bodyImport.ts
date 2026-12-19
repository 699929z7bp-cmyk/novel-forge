/**
 * Word / EPUB / TXT 反向导入正文（阶段 D 26）。
 *
 * 边界先说清楚，免得把「保留格式」吹成「保留排版」：
 *  - 保留的是**结构**：标题层级映射成章标题，段落之间空行分隔，章序不乱；
 *  - 不保留行内样式（粗体 / 斜体 / 字号 / 颜色）——墨稿正文是纯文本，没地方放这些，
 *    真要精排请走导出到 Word 那一侧。
 *
 * 不引第三方 zip 库：项目导出侧已有最小 zip 写入器，这里补一个最小读取器
 * （central directory + store / deflate-raw）。解压用浏览器与 Node 22 内置的
 * DecompressionStream('deflate-raw')，多年后也能用，不会随 npm 包一起烂掉。
 */

export interface ImportedChapter {
  title: string
  content: string
}

/** 从 zip 的中央目录读出所有 entry；坏 zip 抛人话错误 */
async function unzip(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // 找 EOCD（0x06054b50），从尾部往前扫（注释最长 64K）
  let eocd = -1
  const min = Math.max(0, bytes.length - 22 - 65535)
  for (let i = bytes.length - 22; i >= min; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('不是有效的 Word / EPUB 文件（找不到 zip 目录）')
  const count = dv.getUint16(eocd + 10, true)
  let off = dv.getUint32(eocd + 16, true)
  const out = new Map<string, Uint8Array>()
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(off, true) !== 0x02014b50) throw new Error('文件目录损坏，打不开')
    const flags = dv.getUint16(off + 8, true)
    const method = dv.getUint16(off + 10, true)
    const compSize = dv.getUint32(off + 20, true)
    const nameLen = dv.getUint16(off + 28, true)
    const extraLen = dv.getUint16(off + 30, true)
    const commentLen = dv.getUint16(off + 32, true)
    const localOff = dv.getUint32(off + 42, true)
    const name = new TextDecoder().decode(bytes.subarray(off + 46, off + 46 + nameLen))
    // 加密位：解出来也是乱码，不如当场说清是文件加密，请作者另存一份未加密的
    if (flags & 0x0001) throw new Error('文件加了密码，先另存为未加密的 Word / EPUB 再导入')
    // 本地头：30 字节 + 文件名 + 额外字段，之后才是数据
    const lNameLen = dv.getUint16(localOff + 26, true)
    const lExtraLen = dv.getUint16(localOff + 28, true)
    const dataOff = localOff + 30 + lNameLen + lExtraLen
    const raw = bytes.subarray(dataOff, dataOff + compSize)
    if (method === 0) out.set(name, raw)
    else if (method === 8) out.set(name, await inflateRaw(raw))
    else throw new Error(`不支持的压缩方式（${method}），请另存为 docx 再试`)
    off += 46 + nameLen + extraLen + commentLen
  }
  return out
}

async function inflateRaw(raw: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw')
  const writer = ds.writable.getWriter()
  // 复制成 ArrayBuffer 视图：TS 的 Uint8Array<ArrayBufferLike> 不直接兼容 BufferSource<ArrayBuffer>
  const bytes = new Uint8Array(raw.length)
  bytes.set(raw)
  void writer.write(bytes)
  void writer.close()
  const buf = await new Response(ds.readable).arrayBuffer()
  return new Uint8Array(buf)
}

/**
 * 极简 XML 实体还原：先数字实体再命名实体。
 * 顺序有讲究：&amp;#x41; 要先保住字面的 `&#x41;`，不能被二次解码成 A。
 * Word 常用 &#x201C; / &#8212; 表示引号和破折号，漏了会把实体原样带进正文。
 */
const decodeXml = (s: string): string =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')

/** 从一段 OOXML 的 <w:p> 里取文本；w:t 是正文，w:tab 转空格，w:br 转换行 */
function ooxmlParaText(xml: string): string {
  let out = ''
  // w:t 成对标签取正文；w:tab / w:br 是自闭合
  const re = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/?>|<w:br\b[^>]*\/?>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(xml))) {
    if (m[1] !== undefined) out += decodeXml(m[1])
    else if (m[0].startsWith('<w:tab')) out += '  '
    else out += '\n'
  }
  return out.trim()
}

/** 标题样式：Heading1/2/3、标题 1/2/3、数字 1/2/3 都认；其余当作正文 */
function headingLevel(style: string): number {
  const s = style.toLowerCase()
  let m = s.match(/heading\s*([1-9])/)
  if (m) return Number(m[1])
  m = s.match(/标题\s*([1-9])/)
  if (m) return Number(m[1])
  if (/^title$|^标题$/.test(s)) return 1
  if (/^[1-3]$/.test(s.trim())) return Number(s.trim())
  return 0
}

/**
 * 把带标题层级的行切成章。一级/二级标题开新章，三级及以下并进正文。
 * content 用空行分段，保留原文档的段落感。
 */
function rowsToChapters(rows: Array<{ text: string; level: number }>): ImportedChapter[] {
  const chapters: ImportedChapter[] = []
  let cur: ImportedChapter | null = null
  for (const r of rows) {
    if (!r.text) continue
    if (r.level === 1 || r.level === 2) {
      cur = { title: r.text.slice(0, 80), content: '' }
      chapters.push(cur)
    } else if (cur) {
      cur.content += (cur.content ? '\n\n' : '') + r.text
    }
  }
  // 没有标题：整篇算一章，标题用第一段的前 20 字
  if (!chapters.length) {
    const all = rows.map((r) => r.text).filter(Boolean).join('\n\n')
    if (all) chapters.push({ title: all.slice(0, 20), content: all })
  }
  return chapters
}

/** DOCX：读 word/document.xml，按 <w:p> 逐段，认标题样式 */
export async function parseDocx(bytes: Uint8Array): Promise<ImportedChapter[]> {
  const files = await unzip(bytes)
  const doc = files.get('word/document.xml')
  if (!doc) throw new Error('这不是 Word 文档（找不到正文）')
  const xml = new TextDecoder().decode(doc)
  const rows: Array<{ text: string; level: number }> = []
  const paraRe = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g
  let m: RegExpExecArray | null
  while ((m = paraRe.exec(xml))) {
    const block = m[1]
    const style = (block.match(/<w:pStyle\b[^>]*w:val="([^"]+)"/) ?? [])[1] ?? ''
    const text = ooxmlParaText(block)
    if (text) rows.push({ text, level: headingLevel(style) })
  }
  return rowsToChapters(rows)
}

/** XHTML 正文取段落与标题；复用同一个 rowsToChapters，保留结构 */
function xhtmlToRows(html: string): Array<{ text: string; level: number }> {
  const rows: Array<{ text: string; level: number }> = []
  const re = /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>|<p\b[^>]*>([\s\S]*?)<\/p>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(html))) {
    const level = m[1] ? Number(m[1]) : 0
    const inner = m[2] ?? m[3] ?? ''
    const text = decodeXml(inner.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ')).trim()
    if (text) rows.push({ text, level })
  }
  return rows
}

const dirname = (p: string): string => p.replace(/\/[^/]*$/, '')

/** EPUB：container.xml → OPF → spine 顺序，逐 xhtml 合并成一本 */
export async function parseEpub(bytes: Uint8Array): Promise<ImportedChapter[]> {
  const files = await unzip(bytes)
  const container = files.get('META-INF/container.xml')
  if (!container) throw new Error('这不是 EPUB（找不到容器说明）')
  const cxml = new TextDecoder().decode(container)
  const opfPath = (cxml.match(/full-path="([^"]+)"/) ?? [])[1]
  if (!opfPath || !files.has(opfPath)) throw new Error('EPUB 目录损坏，打不开')
  const opf = new TextDecoder().decode(files.get(opfPath)!)
  const base = dirname(opfPath)
  // manifest: id → href。属性顺序不固定（真实 EPUB 常把 href 写在 id 前面），逐个标签取属性，
  // 不能靠一条「id 在前、href 在后」的正则——那会把正常书误判成空 EPUB。
  const manifest = new Map<string, string>()
  const mRe = /<item\b[^>]*>/g
  let m: RegExpExecArray | null
  while ((m = mRe.exec(opf))) {
    const id = (m[0].match(/\bid\s*=\s*"([^"]+)"/) ?? [])[1]
    const href = (m[0].match(/\bhref\s*=\s*"([^"]+)"/) ?? [])[1]
    if (id && href) manifest.set(id, (base ? base + '/' : '') + href)
  }
  // spine: 按阅读顺序取 idref
  const spineRe = /<itemref\b[^>]*idref="([^"]+)"[^>]*\/>/g
  const allRows: Array<{ text: string; level: number }> = []
  while ((m = spineRe.exec(opf))) {
    const href = manifest.get(m[1])
    if (!href || !files.has(href)) continue
    const html = new TextDecoder().decode(files.get(href)!)
    allRows.push(...xhtmlToRows(html))
  }
  if (!allRows.length) throw new Error('EPUB 里没有可导入的正文')
  return rowsToChapters(allRows)
}

/** TXT / Markdown：# 与 #标题 当一级，## 当二级，其余并入正文 */
export function parsePlainText(text: string): ImportedChapter[] {
  const rows: Array<{ text: string; level: number }> = []
  for (const line of text.split(/\r?\n/)) {
    const s = line.trim()
    if (!s) continue
    const md = s.match(/^(#{1,2})\s+(.*)$/)
    if (md) rows.push({ text: md[2].trim(), level: md[1].length })
    else rows.push({ text: s, level: 0 })
  }
  return rowsToChapters(rows)
}
