import { zipStore } from './zip'
import type { ExportChapter, ExportMeta } from './types'

/**
 * 最小但合规的 DOCX（OOXML + ZIP store），不依赖第三方库。
 * 四个部件 + 一个 rels，Word / WPS / 手机端都能直接打开。
 * 不用「HTML 改后缀冒充 .doc」：那会让 Word 弹「格式与扩展名不匹配」。
 */

const XML_ESC = (s: string): string =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'

const run = (text: string, rpr = ''): string =>
  `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}<w:t xml:space="preserve">${XML_ESC(text)}</w:t></w:r>`

const CT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`

const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`

const DOC_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`

function stylesXml(): string {
  const font = '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体"/>'
  const p = (id: string, name: string, size: number, bold: boolean, extra = ''): string =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:pPr><w:spacing w:line="360" w:lineRule="auto"/>${extra}</w:pPr><w:rPr>${font}${bold ? '<w:b/>' : ''}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:style>`
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="${W_NS}"><w:docDefaults><w:rPrDefault><w:rPr>${font}<w:sz w:val="24"/></w:rPr></w:rPrDefault></w:docDefaults>${p('Title', 'Title', 52, true, '<w:jc w:val="center"/>')}${p('Heading1', 'heading 1', 32, true, '<w:keepNext/>')}${p('Body', 'Body Text', 24, false, '<w:ind w:firstLine="480"/>')}</w:styles>`
}

function documentXml(meta: ExportMeta, chapters: ExportChapter[]): string {
  const paras: string[] = []
  paras.push(
    `<w:p><w:pPr><w:pStyle w:val="Title"/><w:jc w:val="center"/></w:pPr>${run(meta.title || '未命名作品', '<w:b/><w:sz w:val="52"/><w:rFonts w:eastAsia="宋体"/>')}</w:p>`,
  )
  if (meta.author?.trim()) {
    paras.push(`<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${run('作者：' + meta.author, '<w:sz w:val="22"/>')}</w:p>`)
  }
  for (const c of chapters) {
    const head = `第 ${c.num} 章${c.title ? '　' + c.title : ''}`
    paras.push(
      `<w:p><w:pPr><w:pStyle w:val="Heading1"/><w:pageBreakBefore/></w:pPr>${run(head, '<w:b/><w:sz w:val="32"/><w:rFonts w:eastAsia="宋体"/>')}</w:p>`,
    )
    const list = String(c.text || '')
      .replace(/\r\n/g, '\n')
      .split(/\n+/)
      .filter((x) => x.trim().length > 0)
    for (const s of list) paras.push(`<w:p><w:pPr><w:pStyle w:val="Body"/></w:pPr>${run(s.trim())}</w:p>`)
  }
  if (!chapters.length) {
    paras.push(`<w:p><w:pPr><w:pStyle w:val="Body"/></w:pPr>${run('（还没有正文）')}</w:p>`)
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W_NS}"><w:body>${paras.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1800" w:bottom="1440" w:left="1800" w:header="851" w:footer="992" w:gutter="0"/></w:sectPr></w:body></w:document>`
}

export function buildDocx(meta: ExportMeta, chapters: ExportChapter[]): Uint8Array {
  const enc = new TextEncoder()
  return zipStore([
    { name: '[Content_Types].xml', data: enc.encode(CT) },
    { name: '_rels/.rels', data: enc.encode(RELS) },
    { name: 'word/document.xml', data: enc.encode(documentXml(meta, chapters)) },
    { name: 'word/styles.xml', data: enc.encode(stylesXml()) },
    { name: 'word/_rels/document.xml.rels', data: enc.encode(DOC_RELS) },
  ])
}
