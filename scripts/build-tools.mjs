/**
 * 扫全库 36 个分片，把「带 ≥2 个可填空」的模板抽成 tools.json（工具台的索引）。
 *
 * 为什么要构建期算：判「有几个空」必须读正文，正文在 3.7MB 分片里；
 * 让前端进素材页就扫一遍全库不划算，所以这里扫一次，落一份约 100KB 的索引，进工具台才拉。
 *
 * 判孔规则必须和 src/lib/toolKit.ts 里的 isHole 完全一致 —— 否则会出现
 * 「索引说 5 个空，点开表单只有 3 个」这种对不上的情况。
 *
 *   node scripts/build-tools.mjs
 */
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

const __dirname = import.meta.dirname
const LIB = path.join(__dirname, '..', 'public', 'library')
const HOLE = /\{([^{}\n]{1,24})\}/g

/** 与 src/lib/toolKit.ts 的 isHole 逐字对应 */
function isHole(inner) {
  const s = String(inner ?? '').trim()
  if (!s) return false
  if (/[":;,]/.test(s)) return false
  if (!/[\u4e00-\u9fa5]/.test(s)) return false
  if (/^[\d\p{P}]/u.test(s)) return false
  return true
}

function holeLabel(raw) {
  return String(raw ?? '').replace(/^填写/, '').trim()
}

const index = JSON.parse(readFileSync(path.join(LIB, 'index.json'), 'utf8'))
const catName = {}
for (const c of index.cats) catName[c.key] = c.name

const tools = []
for (const f of readdirSync(path.join(LIB, 'shard')).sort()) {
  if (!f.endsWith('.json')) continue
  const key = f.replace('.json', '')
  const rows = JSON.parse(readFileSync(path.join(LIB, 'shard', f), 'utf8'))
  for (const it of rows) {
    const holes = []
    for (const m of String(it.content ?? '').matchAll(HOLE)) {
      if (!isHole(m[1])) continue
      const label = holeLabel(m[1])
      if (label && !holes.includes(label)) holes.push(label)
    }
    if (holes.length < 2) continue
    tools.push({
      id: it.id,
      key,
      cat: catName[key] ?? key,
      title: it.title,
      fw: it.framework || '',
      desc: it.desc ?? '',
      len: it.len ?? String(it.content ?? '').length,
      holes,
    })
  }
}

const byCat = {}
for (const t of tools) byCat[t.cat] = (byCat[t.cat] ?? 0) + 1
const holeHist = {}
for (const t of tools) holeHist[t.holes.length] = (holeHist[t.holes.length] ?? 0) + 1
writeFileSync(path.join(LIB, 'tools.json'), JSON.stringify({ v: 1, tools }))

console.log(`tools.json: ${tools.length} 个可填模板 / ${Object.keys(byCat).length} 类`)
console.log(
  '分类:',
  Object.entries(byCat)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${k}:${v}`)
    .join(' | '),
)
console.log(
  '孔数分布:',
  Object.entries(holeHist)
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([k, v]) => `${k}孔:${v}`)
    .join(' | '),
)
