/**
 * 单章导出 Word（第 10 批 E-6）。
 *
 * 目标只有一句：**导出来的 docx 在 Word 里打开就是投稿格式**，不用再手调
 * —— 宋体小四（12pt）、1.5 倍行距、段首缩进两字符、章标题居中加粗。
 *
 * 为什么自己写 OOXML 而不是加个 docx 依赖：这是一本离线书稿工具，
 * 导出是低频动作，为它背一个几百 KB 的库不划算；docx 的容器就是一个 ZIP，
 * 这里用「不压缩（store）」的方式拼出来，Windows 自带的解压与 Word 都认。
 * 单测里会真的把字节解回 XML 校验，e2e 里用 Windows 的 Expand-Archive 验容器。
 */
import type { ChapterRow } from '../db/types'
import { normalizeBody } from './singleChapter'

/* ── 极小的 ZIP 写入器（store，不压缩）────────────────────────────── */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[i] = c >>> 0
  }
  return t
})()

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

interface ZipEntry {
  name: string
  data: Uint8Array
}

/** DOS 时间：定死 2026-01-01 00:00，导出文件的时间戳不该逐次不同（否则二进制没法比对） */
const DOS_TIME = 0
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1

export function zipStore(entries: ZipEntry[]): Uint8Array {
  const enc = new TextEncoder()
  const locals: Uint8Array[] = []
  const centrals: Uint8Array[] = []
  let offset = 0

  for (const e of entries) {
    const name = enc.encode(e.name)
    const crc = crc32(e.data)
    const size = e.data.length

    const local = new Uint8Array(30 + name.length + size)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true) // 版本
    lv.setUint16(6, 0x0800, true) // UTF-8 文件名
    lv.setUint16(8, 0, true) // store
    lv.setUint16(10, DOS_TIME, true)
    lv.setUint16(12, DOS_DATE, true)
    lv.setUint32(14, crc, true)
    lv.setUint32(18, size, true)
    lv.setUint32(22, size, true)
    lv.setUint16(26, name.length, true)
    lv.setUint16(28, 0, true)
    local.set(name, 30)
    local.set(e.data, 30 + name.length)
    locals.push(local)

    const cen = new Uint8Array(46 + name.length)
    const cv = new DataView(cen.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(8, 0x0800, true)
    cv.setUint16(10, 0, true)
    cv.setUint16(12, DOS_TIME, true)
    cv.setUint16(14, DOS_DATE, true)
    cv.setUint32(16, crc, true)
    cv.setUint32(20, size, true)
    cv.setUint32(24, size, true)
    cv.setUint16(28, name.length, true)
    cv.setUint16(30, 0, true)
    cv.setUint16(32, 0, true)
    cv.setUint16(34, 0, true)
    cv.setUint16(36, 0, true)
    cv.setUint32(38, 0, true)
    cv.setUint32(42, offset, true)
    cen.set(name, 46)
    centrals.push(cen)

    offset += local.length
  }

  const cdSize = centrals.reduce((n, c) => n + c.length, 0)
  const end = new Uint8Array(22)
  const ev = new DataView(end.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(4, 0, true)
  ev.setUint16(6, 0, true)
  ev.setUint16(8, entries.length, true)
  ev.setUint16(10, entries.length, true)
  ev.setUint32(12, cdSize, true)
  ev.setUint32(16, offset, true)
  ev.setUint16(20, 0, true)

  const total = offset + cdSize + end.length
  const out = new Uint8Array(total)
  let p = 0
  for (const l of locals) {
    out.set(l, p)
    p += l.length
  }
  for (const c of centrals) {
    out.set(c, p)
    p += c.length
  }
  out.set(end, p)
  return out
}

/* ── OOXML 正文 ─────────────────────────────────────────────── */

const esc = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const FONT = '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体" w:cs="Times New Roman"/>'

/** 正文段落：1.5 倍行距（line=360 auto）+ 段首缩进两字符（firstLineChars=200） */
function bodyPara(text: string): string {
  return (
    '<w:p><w:pPr>' +
    '<w:spacing w:line="360" w:lineRule="auto" w:before="0" w:after="0"/>' +
    '<w:ind w:firstLineChars="200" w:firstLine="480"/>' +
    '<w:jc w:val="both"/>' +
    `<w:rPr>${FONT}<w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr>` +
    '</w:pPr>' +
    `<w:r><w:rPr>${FONT}<w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr><w:t xml:space="preserve">${esc(text)}</w:t></w:r>` +
    '</w:p>'
  )
}

/** 章标题：居中、三号（16pt=32 半磅）、加粗 */
function titlePara(text: string): string {
  return (
    '<w:p><w:pPr>' +
    '<w:spacing w:before="0" w:after="240" w:line="360" w:lineRule="auto"/>' +
    '<w:jc w:val="center"/>' +
    `<w:rPr>${FONT}<w:b/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr>` +
    '</w:pPr>' +
    `<w:r><w:rPr>${FONT}<w:b/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr><w:t xml:space="preserve">${esc(text)}</w:t></w:r>` +
    '</w:p>'
  )
}

const CONTENT_TYPES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
  '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
  '</Types>'

const ROOT_RELS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
  '</Relationships>'

const DOC_RELS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
  '</Relationships>'

const STYLES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
  '<w:docDefaults><w:rPrDefault><w:rPr>' +
  `${FONT}<w:sz w:val="24"/><w:szCs w:val="24"/>` +
  '</w:rPr></w:rPrDefault>' +
  '<w:pPrDefault><w:pPr><w:spacing w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault>' +
  '</w:docDefaults>' +
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
  '</w:styles>'

export interface DocxOptions {
  /** 段首缩进怎么处理：docx 自己会给两字符，所以正文一律去缩进 */
  indent?: 'strip' | 'keep'
}

/**
 * 拼出一章的 docx 字节。
 * 段落口径与 Markdown 导出共用 normalizeBody，避免「导 md 和导 word 排版不一样」。
 */
export function chapterDocx(
  chapter: Pick<ChapterRow, 'index' | 'title' | 'content'>,
  opts: DocxOptions = {},
): Uint8Array {
  const body = normalizeBody(chapter.content, opts.indent === 'keep' ? 'keep' : 'strip')
  const paras = body ? body.split('\n\n') : []
  const title = `第 ${chapter.index} 章${chapter.title ? `　${chapter.title}` : ''}`
  /* § 用 sectPr 定纸张与页边距：A4 + 上下 2.54 / 左右 3.18（Word 中文默认） */
  const sect =
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>' +
    '<w:pgMar w:top="1440" w:right="1800" w:bottom="1440" w:left="1800" w:header="851" w:footer="992" w:gutter="0"/>' +
    '<w:cols w:space="425"/><w:docGrid w:linePitch="312"/></w:sectPr>'
  const document =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:body>' +
    titlePara(title) +
    paras.map(bodyPara).join('') +
    sect +
    '</w:body></w:document>'

  const enc = new TextEncoder()
  return zipStore([
    { name: '[Content_Types].xml', data: enc.encode(CONTENT_TYPES) },
    { name: '_rels/.rels', data: enc.encode(ROOT_RELS) },
    { name: 'word/_rels/document.xml.rels', data: enc.encode(DOC_RELS) },
    { name: 'word/document.xml', data: enc.encode(document) },
    { name: 'word/styles.xml', data: enc.encode(STYLES) },
  ])
}
