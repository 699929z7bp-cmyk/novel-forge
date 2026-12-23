/**
 * 把「墨稿桌面版」内置素材库（BUILTIN_MATERIALS，4.9MB JS）编译成本项目可懒加载的静态分片。
 *
 * 为什么不在运行时直接引用那份 JS：
 * 1) 它是 `var BUILTIN_MATERIALS = [...]` 的脚本，不是模块，打进 bundle 会污染全局且阻断 tree-shaking；
 * 2) 4.9MB 一次性进首包会拖垮启动（本项目现在整包 1.8MB）；
 * 3) 素材页打开率远低于正文页，按分类分片 + 打开时才取索引，首屏零成本。
 *
 * 产物：
 * - public/library/index.json     索引（标题/描述/标签/分类/字数），够搜索用，约几百 KB
 * - public/library/shard/cat-XX.json  每个分类一个全文分片，点开某条再取
 *
 * 用法：node scripts/build-library.mjs [源 data.js 路径]
 * 幂等：不传源路径时用默认值；源不存在就直接报错退出，不静默生成空库。
 */
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SRC = process.argv[2] || process.env.NF_LIB_SRC || 'H:/墨稿/墨稿桌面版/src/materials/data.js'
const OUT = path.join(ROOT, 'public', 'library')

if (!fs.existsSync(SRC)) {
  console.error(`✗ 找不到素材源：${SRC}`)
  process.exit(1)
}

/* data.js 是脚本不是模块：丢进一个干净沙箱里跑，只读它自己定义的 BUILTIN_MATERIALS */
const code = fs.readFileSync(SRC, 'utf8')
const sandbox = {}
vm.createContext(sandbox)
vm.runInContext(code, sandbox, { timeout: 20000 })
const list = sandbox.BUILTIN_MATERIALS
if (!Array.isArray(list) || !list.length) {
  console.error('✗ 源里没有 BUILTIN_MATERIALS 数组')
  process.exit(1)
}

/** 去重：带 dupOf 的条目是同一份正文的别名，只留被指向的那条 */
const byId = new Map()
for (const m of list) {
  if (!m || !m.id) continue
  byId.set(String(m.id), m)
}
const dropped = []
const kept = []
for (const m of byId.values()) {
  const dup = m.dupOf ? String(m.dupOf) : ''
  if (dup && byId.has(dup)) {
    dropped.push({ id: String(m.id), dupOf: dup, title: String(m.title || '') })
    continue
  }
  kept.push(m)
}

/* 分类：保持源里的 category 原文，文件名用序号，避免中文文件名在各平台出问题 */
const cats = [...new Set(kept.map((m) => String(m.category || '通用')))]
const catKey = new Map(cats.map((name, i) => [name, `cat-${String(i + 1).padStart(2, '0')}`]))

const clean = (s, max) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  return max && t.length > max ? t.slice(0, max) + '…' : t
}

const norm = (m) => ({
  id: String(m.id),
  cat: String(m.category || '通用'),
  key: catKey.get(String(m.category || '通用')),
  framework: String(m.framework || ''),
  type: String(m.type || ''),
  title: clean(m.title, 60),
  desc: clean(m.description, 100),
  tags: (Array.isArray(m.tags) ? m.tags : String(m.tags || '').split(',')).map((x) => clean(x, 12)).filter(Boolean).slice(0, 8),
  content: String(m.content || ''),
})

const items = kept.map(norm).filter((x) => x.title)
const byCat = new Map()
for (const it of items) {
  if (!byCat.has(it.key)) byCat.set(it.key, [])
  byCat.get(it.key).push(it)
}

/* Windows 上 rmSync(recursive) 在 H 盘偶发 ENOTEMPTY（重试也压不住，疑似索引/杀软占用）。
   改为「只清旧分片文件、不删目录」，幂等且不会断。 */
fs.mkdirSync(path.join(OUT, 'shard'), { recursive: true })
const shardDir = path.join(OUT, 'shard')
for (const f of fs.readdirSync(shardDir)) {
  try { fs.unlinkSync(path.join(shardDir, f)) } catch (e) { console.warn(`跳过删不掉的旧分片 ${f}：${e.code}`) }
}

/* 索引：紧凑数组，字段顺序固定，注释说明位置 */
const index = {
  v: 1,
  built: new Date().toISOString().slice(0, 10),
  source: '墨稿桌面版 BUILTIN_MATERIALS',
  cats: cats.filter((c) => byCat.has(catKey.get(c))).map((c) => ({ key: catKey.get(c), name: c, n: byCat.get(catKey.get(c)).length })),
  /* [id, catKey, framework, title, desc, tags[], 正文字数] —— 数组比对象省 40% 体积，字段顺序改这里必改 lib/library.ts 的 parse */
  items: items.map((x) => [x.id, x.key, x.framework, x.title, x.desc, x.tags, x.content.length]),
}
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index), 'utf8')

for (const [key, arr] of byCat) {
  const payload = arr.map((x) => ({ id: x.id, title: x.title, framework: x.framework, tags: x.tags, content: x.content }))
  fs.writeFileSync(path.join(OUT, 'shard', `${key}.json`), JSON.stringify(payload), 'utf8')
}

const size = (p) => fs.statSync(p).size
const idxSize = size(path.join(OUT, 'index.json'))
const shardBytes = fs.readdirSync(path.join(OUT, 'shard')).reduce((n, f) => n + size(path.join(OUT, 'shard', f)), 0)
const kb = (n) => (n / 1024).toFixed(0) + ' KB'
console.log(`源条目 ${list.length}，去重丢 ${dropped.length}，入库 ${items.length}`)
console.log(`分类 ${index.cats.length} 个：` + index.cats.map((c) => `${c.name}(${c.n})`).join('、'))
console.log(`索引 ${kb(idxSize)}，分片合计 ${kb(shardBytes)}，正文字数 ${(items.reduce((n, x) => n + x.content.length, 0) / 10000).toFixed(0)} 万`)
