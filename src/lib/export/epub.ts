import { zipStore } from './zip'
import type { ExportChapter, ExportMeta } from './types'

/**
 * 最小但合规的 EPUB 3（复用 zip 的 store，不引第三方库）。
 * EPUB 只是 OCF 容器 + XHTML + OPF，多装一个 zip 依赖不划算。
 * mimetype 必须是 zip 里第一条且不压缩，否则阅读器直接打不开——verifyEpub 就是拦这个。
 */

const enc = new TextEncoder()

const esc = (s: string): string =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const xhtml = (title: string, body: string): string =>
  '<?xml version="1.0" encoding="utf-8"?>\n' +
  '<!DOCTYPE html>\n' +
  '<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="zh-CN" lang="zh-CN">\n' +
  '<head><meta charset="utf-8"/><title>' +
  esc(title) +
  '</title><link rel="stylesheet" type="text/css" href="style.css"/></head>\n' +
  '<body>\n' +
  body +
  '\n</body>\n</html>'

const paras = (text: string): string =>
  String(text || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => '<p>' + esc(line) + '</p>')
    .join('\n')

export function buildEpub(meta: ExportMeta, chapters: ExportChapter[]): Uint8Array {
  return zipStore(pack(meta, chapters))
}

/** 结构自检：返回 null = 通过，否则给人话原因。导出前拦，不把坏文件写到用户磁盘上。 */
export function verifyEpub(bytes: Uint8Array): string | null {
  if (!bytes || bytes.length < 38) return '文件过短，连 ZIP 头都不完整'
  const u16 = (o: number): number => (bytes[o] | (bytes[o + 1] << 8)) >>> 0
  const u32 = (o: number): number =>
    (bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24)) >>> 0
  if (u32(0) !== 0x04034b50) return '首条不是 ZIP 本地文件头'
  if (u16(8) !== 0) return 'mimetype 被压缩了（EPUB 规范要求 store）'
  const nameLen = u16(26)
  const extraLen = u16(28)
  const nameEnd = 30 + nameLen
  if (nameEnd > bytes.length) return 'ZIP 头里的文件名越界'
  const name = new TextDecoder().decode(bytes.slice(30, nameEnd))
  if (name !== 'mimetype') return '首条条目不是 mimetype（实际是 ' + name + '）'
  const dataStart = nameEnd + extraLen
  const dataEnd = dataStart + u32(18)
  if (dataEnd > bytes.length) return 'mimetype 数据越界'
  const payload = new TextDecoder().decode(bytes.slice(dataStart, dataEnd))
  if (payload !== 'application/epub+zip') return 'mimetype 内容不对：' + payload
  return null
}

function pack(meta: ExportMeta, chapters: ExportChapter[]): Array<{ name: string; data: Uint8Array }> {
  const title = meta.title || '未命名作品'
  const author = meta.author || '佚名'
  const d = new Date()
  const stamp = d.toISOString().replace(/\.\d{3}Z$/, 'Z')
  const uid = 'urn:uuid:novel-forge-' + d.getTime()

  const chFiles: Array<{ name: string; data: Uint8Array }> = []
  const items: string[] = []
  const refs: string[] = []
  const nav: string[] = []

  chapters.forEach((c, i) => {
    const no = 'ch' + String(i + 1).padStart(3, '0')
    const head = '第 ' + (Number(c.num) || i + 1) + ' 章' + (c.title ? '　' + c.title : '')
    const body = '<h1>' + esc(head) + '</h1>\n' + paras(c.text)
    chFiles.push({ name: 'OEBPS/' + no + '.xhtml', data: enc.encode(xhtml(head, body)) })
    items.push('<item id="' + no + '" href="' + no + '.xhtml" media-type="application/xhtml+xml"/>')
    refs.push('<itemref idref="' + no + '"/>')
    nav.push('<li><a href="' + no + '.xhtml">' + esc(head) + '</a></li>')
  })

  const cover = xhtml(
    title,
    '<h1 class="book-title">' + esc(title) + '</h1>\n<p class="book-author">' + esc(author) + '</p>',
  )

  const navDoc = xhtml('目录', '<nav epub:type="toc" id="toc"><h1>目录</h1><ol>' + nav.join('\n') + '</ol></nav>').replace(
    '<html xmlns="http://www.w3.org/1999/xhtml"',
    '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"',
  )

  const css =
    'body{font-family:"Noto Serif CJK SC","Source Han Serif SC",serif;line-height:1.8;margin:1.2em;color:#1a1a1a;}' +
    'h1{font-size:1.25em;margin:1.2em 0 .8em;}p{margin:0 0 .9em;text-indent:2em;}' +
    '.book-title{font-size:2em;text-align:center;margin-top:2em;}.book-author{text-align:center;text-indent:0;color:#555;}'

  const opf =
    '<?xml version="1.0" encoding="utf-8"?>\n' +
    '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="zh-CN">\n' +
    '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n' +
    '<dc:identifier id="bookid">' +
    uid +
    '</dc:identifier>\n<dc:title>' +
    esc(title) +
    '</dc:title>\n<dc:language>zh-CN</dc:language>\n<dc:creator>' +
    esc(author) +
    '</dc:creator>\n<meta property="dcterms:modified">' +
    stamp +
    '</meta>\n</metadata>\n<manifest>\n' +
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>\n' +
    '<item id="css" href="style.css" media-type="text/css"/>\n' +
    '<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>\n' +
    items.join('\n') +
    '\n</manifest>\n<spine>\n<itemref idref="cover"/>\n' +
    refs.join('\n') +
    '\n</spine>\n</package>'

  const container =
    '<?xml version="1.0" encoding="utf-8"?>\n' +
    '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\n' +
    '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>\n' +
    '</container>'

  return [
    { name: 'mimetype', data: enc.encode('application/epub+zip') },
    { name: 'META-INF/container.xml', data: enc.encode(container) },
    { name: 'OEBPS/content.opf', data: enc.encode(opf) },
    { name: 'OEBPS/nav.xhtml', data: enc.encode(navDoc) },
    { name: 'OEBPS/style.css', data: enc.encode(css) },
    { name: 'OEBPS/cover.xhtml', data: enc.encode(cover) },
    ...chFiles,
  ]
}
