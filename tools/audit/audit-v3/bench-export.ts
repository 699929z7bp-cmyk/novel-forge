// 一次性证据脚本：把 2000 章夹具导出为真实 TXT/DOCX/EPUB 文件并做结构校验
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { buildExport } from '../../../src/lib/export/build.ts'

const raw = JSON.parse(readFileSync('tools/audit/audit-v3/fixtures/book-2000.json', 'utf8'))
const project = raw.data.projects[0]
const chapters = raw.data.chapters
const outDir = 'tools/audit/audit-v3/exports'
mkdirSync(outDir, { recursive: true })

const rows = []
for (const fmt of ['txt', 'docx', 'epub'] as const) {
  const t0 = Date.now()
  const file = buildExport(project, chapters, fmt)
  const ms = Date.now() - t0
  const path = `${outDir}/book-2000.${fmt}`
  writeFileSync(path, file.bytes)
  rows.push({ fmt, name: file.name, mime: file.mime, ms, bytes: file.bytes.length, path })
}
// 结构校验
const docx = readFileSync(`${outDir}/book-2000.docx`)
const epub = readFileSync(`${outDir}/book-2000.epub`)
const txt = readFileSync(`${outDir}/book-2000.txt`, 'utf8')
const hasPK = docx[0] === 0x50 && docx[1] === 0x4b
const docxText = docx.toString('latin1')
const hasContentTypes = docxText.includes('[Content_Types].xml')
const hasDocXml = docxText.includes('word/document.xml')
const epubText = epub.toString('latin1')
const epubHasMime = epubText.includes('application/epub+zip')
const epubHasOpf = epubText.includes('.opf')
const epubEntries = (epubText.match(/PK\x03\x04/g) || []).length
const txtHeads = txt.split('\n').filter((l) => l.startsWith('第 ')).length
const txHead = txt.slice(0, 200).replace(/\n/g, ' | ')

console.log('@@JSON@@')
console.log(JSON.stringify({ rows, checks: { docxZipSig: hasPK, hasContentTypes, hasDocXml, epubHasMime, epubHasOpf, epubEntries, txtChapterHeads: txtHeads, txHead } }, null, 2))

