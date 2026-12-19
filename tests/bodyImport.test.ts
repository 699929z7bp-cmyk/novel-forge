import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { deflateRawSync } from 'node:zlib'
import { zipStore } from '../src/lib/export/zip'
import { parseDocx, parseEpub, parsePlainText } from '../src/lib/import/bodyImport'

const enc = new TextEncoder()

/** 造一个 deflate 压缩的单 entry zip（真实 docx 多半是这种），验证解压分支 */
function zipDeflate(name: string, text: string, flags = 0): Uint8Array {
  const data = deflateRawSync(Buffer.from(text, 'utf8'))
  const nb = enc.encode(name)
  const crc = (() => {
    let c = 0xffffffff
    for (const b of Buffer.from(text, 'utf8')) {
      c ^= b
      for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    return (c ^ 0xffffffff) >>> 0
  })()
  const u16 = (v: number) => [v & 255, (v >>> 8) & 255]
  const u32 = (v: number) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]
  const local = [
    ...u32(0x04034b50), ...u16(20), ...u16(flags), ...u16(8), ...u16(0), ...u16(0),
    ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(nb.length), ...u16(0), ...nb,
  ]
  const central = [
    ...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(flags), ...u16(8), ...u16(0), ...u16(0),
    ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(nb.length), ...u16(0), ...u16(0),
    ...u16(0), ...u16(0), ...u32(0), ...u32(0), ...nb,
  ]
  const eocd = [
    ...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(1), ...u16(1),
    ...u32(central.length), ...u32(local.length + data.length), ...u16(0),
  ]
  return new Uint8Array([...local, ...data, ...central, ...eocd])
}

const docxXml = (paras: string[]) =>
  `<?xml version="1.0"?><w:document><w:body>${paras.join('')}</w:body></w:document>`
const para = (text: string, style = '') =>
  `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t>${text}</w:t></w:r></w:p>`

test('纯文本：# 标题分章、段落留空行，无标题整篇算一章', () => {
  const chapters = parsePlainText('# 第一章 夜谈\n\n他推门进来。\n\n屋里没人。\n\n## 第二章 追猎\n\n雨停了。')
  assert.equal(chapters.length, 2)
  assert.equal(chapters[0].title, '第一章 夜谈')
  assert.ok(chapters[0].content.includes('他推门进来。\n\n屋里没人。'))
  assert.equal(chapters[1].title, '第二章 追猎')

  const plain = parsePlainText('没有标题的一段。\n接着第二段。')
  assert.equal(plain.length, 1)
  assert.ok(plain[0].content.includes('没有标题的一段。'))
})

test('DOCX（store）：标题样式切章、正文段落保留', async () => {
  const xml = docxXml([
    para('长夜', 'Heading1'),
    para('第一节的正文。'),
    para('又一段。'),
    para('追猎', 'Heading2'),
    para('雨停了。'),
  ])
  const bytes = zipStore([{ name: 'word/document.xml', data: enc.encode(xml) }])
  const chapters = await parseDocx(bytes)
  assert.equal(chapters.length, 2)
  assert.equal(chapters[0].title, '长夜')
  assert.equal(chapters[1].title, '追猎')
  assert.ok(chapters[0].content.includes('第一节的正文。\n\n又一段。'))
})

test('DOCX（deflate）：真实压缩样本也能解开', async () => {
  const xml = docxXml([para('楔子', '1'), para('压缩也能读。')])
  const bytes = zipDeflate('word/document.xml', xml)
  const chapters = await parseDocx(bytes)
  assert.equal(chapters.length, 1)
  assert.equal(chapters[0].title, '楔子')
  assert.ok(chapters[0].content.includes('压缩也能读。'))
})

test('DOCX：XML 实体还原、非标题样式不切章', async () => {
  const xml = docxXml([
    para('第一章 &amp; 开始', 'title'),
    para('他说 &quot;走&quot;。'),
    para('普通段落', 'Normal'),
  ])
  const chapters = await parseDocx(zipStore([{ name: 'word/document.xml', data: enc.encode(xml) }]))
  assert.equal(chapters.length, 1)
  assert.equal(chapters[0].title, '第一章 & 开始')
  assert.ok(chapters[0].content.includes('他说 "走"。'))
  assert.ok(chapters[0].content.includes('普通段落'))
})

test('EPUB：按 container → OPF spine 顺序取正文，h1 切章', async () => {
  const container = `<?xml version="1.0"?><container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>`
  const opf = `<?xml version="1.0"?><package><manifest>
    <item id="c1" href="ch1.xhtml"/><item id="c2" href="ch2.xhtml"/>
  </manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>`
  const ch1 = `<html><body><h1>序章</h1><p>第一段。</p><p>第二段。</p></body></html>`
  const ch2 = `<html><body><h1>正文</h1><p>开始了。</p></body></html>`
  const bytes = zipStore([
    { name: 'META-INF/container.xml', data: enc.encode(container) },
    { name: 'OEBPS/content.opf', data: enc.encode(opf) },
    { name: 'OEBPS/ch1.xhtml', data: enc.encode(ch1) },
    { name: 'OEBPS/ch2.xhtml', data: enc.encode(ch2) },
  ])
  const chapters = await parseEpub(bytes)
  assert.equal(chapters.length, 2)
  assert.equal(chapters[0].title, '序章')
  assert.equal(chapters[1].title, '正文')
  assert.ok(chapters[0].content.includes('第一段。\n\n第二段。'))
})

test('坏文件给出人话错误，不白屏', async () => {
  await assert.rejects(() => parseDocx(enc.encode('这不是 zip')), /不是有效的 Word/)
  const zip = zipStore([{ name: 'META-INF/container.xml', data: enc.encode('<container/>') }])
  await assert.rejects(() => parseEpub(zip), /找不到容器说明|EPUB 目录损坏/)
})

test('DOCX：数字实体还原，&amp;#x41; 不被二次解码', async () => {
  const xml = docxXml([
    para('第一章 &#x201C;夜谈&#x201D;', 'Heading1'),
    para('他说 &#8212; 走。 &amp;#x41; 是字面量。'),
  ])
  const chapters = await parseDocx(zipStore([{ name: 'word/document.xml', data: enc.encode(xml) }]))
  assert.equal(chapters[0].title, '第一章 “夜谈”')
  assert.ok(chapters[0].content.includes('他说 — 走。 &#x41; 是字面量。'))
})

test('DOCX：加密文件当场说明原因，不把乱码塞进正文', async () => {
  const zip = zipDeflate('word/document.xml', docxXml([para('不该读出来')]), 0x0001)
  await assert.rejects(() => parseDocx(zip), /加了密码|未加密/)
})

test('EPUB：manifest 属性顺序颠倒也能按 spine 读出正文', async () => {
  const container = `<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>`
  // href 在 id 前面、单标签不带自闭合斜杠，都是合规 OPF 的常见写法
  const opf = `<package><manifest>
    <item href="ch1.xhtml" id="c1"/><item href="ch2.xhtml" id="c2"/>
  </manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>`
  const bytes = zipStore([
    { name: 'META-INF/container.xml', data: enc.encode(container) },
    { name: 'OEBPS/content.opf', data: enc.encode(opf) },
    { name: 'OEBPS/ch1.xhtml', data: enc.encode('<h1>序章</h1><p>第一段。</p>') },
    { name: 'OEBPS/ch2.xhtml', data: enc.encode('<h1>正文</h1><p>开始了。</p>') },
  ])
  const chapters = await parseEpub(bytes)
  assert.equal(chapters.length, 2)
  assert.equal(chapters[0].title, '序章')
  assert.equal(chapters[1].title, '正文')
})
