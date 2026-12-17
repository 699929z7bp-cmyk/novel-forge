import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildExport, buildVolumeZip, pickChapters } from '../src/lib/export/build'
import { hasUtf8Flag, listZipEntries, makeChapter, makeProject, makeVolume } from './support'
import type { ChapterRow } from '../src/db/types'

const dec = new TextDecoder()
const ascii = (n: string) => /^[\x20-\x7e]+$/.test(n)
const project = makeProject({ title: '测试书' })
// 分卷分组靠章节 id 认领（真实数据都来自库，一定有 id），夹具也把 id 写上
const chapters: ChapterRow[] = [
  makeChapter(1, { id: 1, index: 1, title: '破钟', content: '第一段正文。\n\n第二段正文。' }),
  makeChapter(1, { id: 2, index: 2, title: '空章', content: '   ' }),
  makeChapter(1, { id: 3, index: 3, title: '转折 & <危险>', content: '这里有 a<b&c 这样的字符。' }),
]

test('txt：跳过空章但不改章号，开头带 BOM', () => {
  const file = buildExport(project, chapters, 'txt')
  // TextDecoder 默认会吞掉 BOM，所以直接看原始字节 EF BB BF
  assert.deepEqual(Array.from(file.bytes.subarray(0, 3)), [0xef, 0xbb, 0xbf], '开头要有 BOM，老记事本才认 UTF-8')
  const text = dec.decode(file.bytes)
  assert.match(text, /第 1 章　破钟/)
  assert.match(text, /第 3 章/)
  assert.doesNotMatch(text, /第 2 章/, '空章不该出现')
})

test('md：标题层级正确', () => {
  const text = dec.decode(buildExport(project, chapters, 'md').bytes)
  assert.match(text, /^# 测试书$/m)
  assert.match(text, /^## 第 1 章　破钟$/m)
})

test('html：单文件、正文转义、带目录锚点', () => {
  const html = dec.decode(buildExport(project, chapters, 'html').bytes)
  assert.match(html, /^<!doctype html>/)
  assert.match(html, /href="#ch-1"/)
  assert.match(html, /id="ch-3"/)
  assert.match(html, /a&lt;b&amp;c/, '正文里的尖括号要转义')
  assert.doesNotMatch(html, /<script/, '不带外链和脚本')
})

test('docx：是一个能认出结构的 zip', () => {
  const file = buildExport(project, chapters, 'docx')
  assert.equal(file.bytes[0], 0x50)
  assert.equal(file.bytes[1], 0x4b)
  const entries = listZipEntries(file.bytes)
  const names = entries.map((e) => e.name)
  assert.ok(names.includes('[Content_Types].xml'))
  assert.ok(names.includes('word/document.xml'))
  assert.ok(names.every(ascii), '条目名必须是 ASCII')
  const doc = dec.decode(entries.find((e) => e.name === 'word/document.xml')!.data)
  assert.match(doc, /第 1 章/)
  assert.match(doc, /第一段正文/)
})


test('epub：mimetype 是第一条且不压缩，整包自检通过', () => {
  const file = buildExport(project, chapters, 'epub') // 自检不过会直接抛
  const entries = listZipEntries(file.bytes)
  assert.equal(entries[0].name, 'mimetype')
  assert.equal(entries[0].method, 0, 'mimetype 必须不压缩')
  assert.equal(dec.decode(entries[0].data), 'application/epub+zip')
  assert.ok(entries.some((e) => e.name === 'META-INF/container.xml'))
})

test('按卷打包：中文文件名带 UTF-8 标志位，卷外的章进未分卷', () => {
  const volumes = [makeVolume(1, { index: 1, title: '上卷', goal: '站稳脚跟', conflict: '同门排挤', fromChapter: 1, toChapter: 2 })]
  const file = buildVolumeZip(project, chapters, volumes)
  const entries = listZipEntries(file.bytes)
  const names = entries.map((e) => e.name)
  assert.ok(names.includes('测试书/第01卷-上卷.txt'), names.join(','))
  assert.ok(names.includes('测试书/未分卷.txt'), '第 3 章不在任何卷里')
  assert.ok(entries.every((e) => hasUtf8Flag(e.flags)), '中文名不置 bit11，Windows 解压会乱码')
  const volTxt = dec.decode(entries.find((e) => e.name === '测试书/第01卷-上卷.txt')!.data)
  assert.match(volTxt, /区间：第 1–2 章/)
  assert.match(volTxt, /目标：站稳脚跟/)
  assert.match(volTxt, /冲突：同门排挤/)
  assert.match(volTxt, /第 1 章/)
})

test('没有正文时给出人话错误，而不是导出空文件', () => {
  const empty = [makeChapter(1, { id: 1, index: 1, content: '   ' })]
  assert.equal(pickChapters(empty).length, 0)
  assert.throws(() => buildExport(project, empty, 'txt'), /还没有正文可导出/)
})