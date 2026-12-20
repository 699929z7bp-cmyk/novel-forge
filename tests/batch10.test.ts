import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { splitSentences, sentenceAt, normalizeRate } from '../src/lib/tts'
import { chapterSelfCheck, warnCount } from '../src/lib/selfCheck'
import { voiceSamples } from '../src/lib/voiceSamples'
import { wordBand } from '../src/lib/wordBand'
import { bookDocx, chapterDocx, zipStore } from '../src/lib/docx'

/* ── E-1 断句：一个字都不许丢 ── */

test('E-1 断句首尾相接，拼回来等于原文（含引号、省略号、换行）', () => {
  const text = '他把窗推开。雪落下来……「你来了？」她没有回头！\n第三段在这里；还有一句'
  const list = splitSentences(text)
  assert.equal(list.map((s) => s.text).join(''), text)
  assert.equal(list[0].start, 0)
  assert.equal(list[list.length - 1].end, text.length)
  for (const s of list) assert.ok(s.end > s.start)
})

test('E-1 3000 字长章不掉句（朗读验收的那一条）', () => {
  const para = '他推开窗，雪落在青石阶上，一层一层，很快就把脚印盖住了。「走吧。」她说。'
  const text = Array.from({ length: 30 }, () => para).join('\n')
  const list = splitSentences(text)
  assert.equal(list.map((s) => s.text).join(''), text)
  assert.ok(list.length > 60, `只切出 ${list.length} 句`)
  for (const s of list) assert.ok(s.text.length <= 80, `有句子长 ${s.text.length} 字`)
})

test('E-1 超长无标点段落会硬切，不会整段一句读不完', () => {
  const text = '啊'.repeat(500)
  const list = splitSentences(text)
  assert.equal(list.map((s) => s.text).join(''), text)
  assert.ok(list.every((s) => s.text.length <= 60))
})

test('E-1 光标落点决定"从哪句开始"', () => {
  const text = '第一句。第二句。第三句。'
  const list = splitSentences(text)
  assert.equal(sentenceAt(list, 0), 0)
  assert.equal(sentenceAt(list, 4), 1)
  assert.equal(sentenceAt(list, 8), 2)
  assert.equal(sentenceAt(list, 999), 2)
  assert.equal(sentenceAt([], 0), -1)
})

test('E-1 语速只认 0.8 / 1 / 1.2，别的值回 1', () => {
  assert.equal(normalizeRate('0.8'), 0.8)
  assert.equal(normalizeRate('1.2'), 1.2)
  assert.equal(normalizeRate('1'), 1)
  assert.equal(normalizeRate('3'), 1)
  assert.equal(normalizeRate(null), 1)
})

/* ── E-4 章末自检 5 项 ── */

const SHORT = '他推开门。「谁？」屋里没人。'
const BAD = [
  '他把当年的事从头说了一遍，' + '这些设定说明写得很长，'.repeat(30) + '。',
  '他被抓住，被押走，被审了一夜。',
  '「你走吧。」她说。',
  '一切才刚刚开始',
].join('\n')

test('E-4 五项都给出结论，且没正文时全标人工', () => {
  const empty = chapterSelfCheck({ content: '  ' })
  assert.equal(empty.length, 5)
  assert.ok(empty.every((i) => i.status === 'manual'))
  const items = chapterSelfCheck({ content: SHORT })
  assert.deepEqual(items.map((i) => i.key), ['expo', 'passive', 'dialog', 'hook', 'ending'])
})

test('E-4 长说明文 / 连续被动 / 章末套话都能抓到，并给位置', () => {
  const items = chapterSelfCheck({ content: BAD, prevContent: BAD })
  const expo = items.find((i) => i.key === 'expo')!
  assert.equal(expo.status, 'warn')
  assert.ok(typeof expo.at === 'number' && expo.at! >= 0)
  assert.equal(items.find((i) => i.key === 'passive')!.status, 'warn')
  assert.equal(items.find((i) => i.key === 'ending')!.status, 'warn')
  assert.ok(warnCount(items) >= 3)
})

test('E-4 对话比：通篇叙述会提示，正常区间不提示', () => {
  const narrative = chapterSelfCheck({ content: '雪落在青石阶上，一层一层。'.repeat(20) })
  assert.equal(narrative.find((i) => i.key === 'dialog')!.status, 'warn')
  const normal = chapterSelfCheck({ content: '「走吧。」他说。「好。」她说。'.repeat(6) })
  assert.equal(normal.find((i) => i.key === 'dialog')!.status, 'ok')
})

test('E-4 章末留扣：设了钩子但章末收满要说出来', () => {
  const flat = chapterSelfCheck({ content: '他们回家了。灯灭了。', hookType: '悬念' })
  const hook = flat.find((i) => i.key === 'hook')!
  assert.equal(hook.status, 'warn')
  assert.ok(hook.text.includes('悬念'))
  const open = chapterSelfCheck({ content: '他回头，门后却站着一个人。' })
  assert.equal(open.find((i) => i.key === 'hook')!.status, 'ok')
})

/* ── E-3 角色语气样本 ── */

test('E-3 抓到与名字同句的台词，最多两条且最有后的优先', () => {
  const text = [
    '沈砚说：「我不去。」',
    '雪很大。',
    '沈砚笑了一下。「那就明天。」',
    '沈砚走了。「记得关门。」',
  ].join('\n')
  assert.deepEqual(voiceSamples(text, '沈砚'), ['那就明天。', '记得关门。'])
})

test('E-3 名字在上一句、台词在下一句也算（中文常见写法）', () => {
  const text = '沈砚冷笑一声。\n「你算什么东西。」'
  assert.deepEqual(voiceSamples(text, '沈砚'), ['你算什么东西。'])
})

test('E-3 名字一个字、或对不上时不给样本', () => {
  assert.deepEqual(voiceSamples('甲说：「走。」', '甲'), [])
  assert.deepEqual(voiceSamples('「走吧。」', '沈砚'), [])
  assert.deepEqual(voiceSamples('', '沈砚'), [])
})

/* ── E-5 字数区间带 ── */

test('E-5 1800 偏短、2600 区间内、5000 偏长', () => {
  assert.equal(wordBand(1800).state, 'short')
  assert.equal(wordBand(2600).state, 'ok')
  assert.equal(wordBand(5000).state, 'long')
  assert.equal(wordBand(1800).label, '偏短')
  assert.equal(wordBand(2600).label, '区间内')
  assert.equal(wordBand(5000).label, '偏长')
})

test('E-5 指针比例永远在 0–1，0 字与超大字数都不越界', () => {
  for (const n of [0, -5, 100, 2000, 4000, 99999]) {
    const b = wordBand(n)
    assert.ok(b.pct >= 0 && b.pct <= 1, `${n} → ${b.pct}`)
  }
  assert.equal(wordBand(0).pct, 0)
  assert.equal(wordBand(99999).pct, 1)

  // 2026-12-20 联动修正：区间读本书单章目标（0.8–1.6 倍），不再写死 2000–4000
  assert.equal(wordBand(5000, 4800, 9600).state, 'ok', '目标 6000 的书：5000 字在区间内')
  assert.equal(wordBand(3000, 4800, 9600).state, 'short', '目标 6000 的书：3000 字偏短')
  assert.equal(wordBand(10000, 4800, 9600).state, 'long', '目标 6000 的书：10000 字偏长')
})

/* ── E-6 docx 容器与排版 ── */

/** 把 store 方式的 zip 再读回来：验容器没写坏（Word 打不开的文件先在这里红） */
function unzipStore(bytes: Uint8Array): Record<string, string> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const dec = new TextDecoder()
  const out: Record<string, string> = {}
  let p = 0
  while (p + 30 <= bytes.length && dv.getUint32(p, true) === 0x04034b50) {
    const nameLen = dv.getUint16(p + 26, true)
    const extra = dv.getUint16(p + 28, true)
    const size = dv.getUint32(p + 18, true)
    const name = dec.decode(bytes.subarray(p + 30, p + 30 + nameLen))
    const start = p + 30 + nameLen + extra
    out[name] = dec.decode(bytes.subarray(start, start + size))
    p = start + size
  }
  return out
}

test('E-6 导出的 docx 是一个能读回来的 zip，五个部件齐全', () => {
  const bytes = chapterDocx({ index: 3, title: '雪夜', content: '第一段。\n第二段。' })
  const files = unzipStore(bytes)
  assert.deepEqual(Object.keys(files).sort(), [
    '[Content_Types].xml',
    '_rels/.rels',
    'word/_rels/document.xml.rels',
    'word/document.xml',
    'word/styles.xml',
  ])
  assert.equal(bytes[0], 0x50)
  assert.equal(bytes[1], 0x4b)
})

test('E-6 排版落到位：宋体小四、1.5 倍行距、段首缩进两字符、标题居中', () => {
  const xml = unzipStore(chapterDocx({ index: 3, title: '雪夜', content: '第一段。\n第二段。' }))['word/document.xml']
  assert.ok(xml.includes('w:eastAsia="宋体"'))
  assert.ok(xml.includes('<w:sz w:val="24"/>'), '正文不是小四（24 半磅）')
  assert.ok(xml.includes('w:line="360"'), '不是 1.5 倍行距')
  assert.ok(xml.includes('w:firstLineChars="200"'), '段首没有缩进两字符')
  assert.ok(xml.includes('<w:jc w:val="center"/>'), '标题没有居中')
  assert.ok(xml.includes('第 3 章　雪夜'))
  assert.equal((xml.match(/<w:p>/g) ?? []).length, 3) // 标题 + 两段
})

test('E-6 空章只出标题，不生成一堆空段落', () => {
  const xml = unzipStore(chapterDocx({ index: 9, title: '', content: '  \n\n ' }))['word/document.xml']
  assert.equal((xml.match(/<w:p>/g) ?? []).length, 1)
  assert.ok(xml.includes('第 9 章'))
})

test('E-6 XML 特殊字符被转义，不会把文档写坏', () => {
  const xml = unzipStore(chapterDocx({ index: 1, title: 'A&B<C>', content: '他说 <这是> & 那个。' }))['word/document.xml']
  assert.ok(xml.includes('A&amp;B&lt;C&gt;'))
  assert.ok(xml.includes('&lt;这是&gt; &amp; 那个'))
})

test('E-6 同一章导出两次字节完全一样（时间戳写死，便于比对）', () => {
  const a = chapterDocx({ index: 1, title: 'T', content: '正文。' })
  const b = chapterDocx({ index: 1, title: 'T', content: '正文。' })
  assert.deepEqual(Array.from(a), Array.from(b))
})

test('E-6 zipStore 对空条目列表也能产出合法的空包', () => {
  const bytes = zipStore([])
  assert.equal(bytes.length, 22)
  assert.equal(bytes[0], 0x50)
})

test('整本导出：空章跳过、章间分页、标题与段落数对得上', () => {
  const res = bookDocx([
    { index: 1, title: '开头', content: '第一段。\n第二段。' },
    { index: 2, title: '空着', content: '   ' },
    { index: 3, title: '结尾', content: '收束。' },
  ])
  const xml = unzipStore(res.bytes)["word/document.xml"]
  assert.equal(res.used, 2, '只该写进两章')
  assert.equal(res.skipped, 1, '空章要报出来，不偷偷写空白页')
  assert.ok(xml.includes('第 1 章　开头'))
  assert.ok(xml.includes('第 3 章　结尾'))
  assert.ok(!xml.includes('第 2 章'), '空章不该出现标题')
  assert.equal((xml.match(/<w:br w:type="page"\/>/g) ?? []).length, 1, '两章之间一个分页符，第一章前不分页')
  assert.equal((xml.match(/<w:p>/g) ?? []).length, 6, '标题 2 + 段落 3 + 分页段 1')
  assert.ok(xml.includes('<w:sectPr>'), '纸张与页边距要在')
})

test('整本导出：全是空章时不写纸张段、used 为 0', () => {
  const res = bookDocx([{ index: 1, title: '甲', content: '' }, { index: 2, title: '乙', content: '  ' }])
  assert.equal(res.used, 0)
  assert.equal(res.skipped, 2)
  const xml = unzipStore(res.bytes)["word/document.xml"]
  assert.ok(!xml.includes('<w:sectPr>'))
})

test('整本导出：同一份数据导两次字节完全一样', () => {
  const rows = [{ index: 1, title: 'A', content: '正文。' }, { index: 2, title: 'B', content: '正文二。' }]
  const a = bookDocx(rows)
  const b = bookDocx(rows)
  assert.deepEqual(Array.from(a.bytes), Array.from(b.bytes))
})
