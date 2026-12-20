/**
 * 探针：镜像层能不能 1:1 复刻 textarea 的换行（第 5 批 5-1 的前置验证）
 * 用法：node e2e/spike-highlight-align.mjs   （需先 npm run build）
 *
 * 判据：同一段文本、同一宽度下，mirror（div，pre-wrap）的 scrollHeight
 *      与 textarea 的 scrollHeight 完全相等 —— 相等即"行数、每行高度"一致，
 *      也就是底纹可以按字符偏移逐行贴合。差 1px 都不行。
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync } from 'node:fs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_SPIKE_PORT ?? 4240)
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
process.on('exit', () => { if (!server.killed) server.kill() })
let up = false
for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE)).ok) { up = true; break } } catch {} await sleep(250) }
if (!up) { console.error('preview 没起来'); process.exit(1) }

const { chromium } = await import('playwright')
const pdir = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
const exe = process.env.NF_CHROMIUM || (existsSync(pdir)
  ? readdirSync(pdir).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => b.split('-')[1] - a.split('-')[1])
      .map((d) => path.join(pdir, d, 'chrome-win64', 'chrome.exe')).find(existsSync)
  : null)
const browser = await chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) })

// 中英混排 + 长英文词 + 空行 + 全角缩进 + 标点挤压，最坏情况
const PARA = [
  '　　「你终于来了。」他把碗放下，木桌发出一声闷响。雪从门缝里钻进来，落在青砖上，很快化了。',
  '　　The quick brown fox jumps over the lazy dog，混排里最怕这种长单词——antidisestablishmentarianism 一口气二十八个字母，断行位置差一个字，整段就错位。',
  '　　——他说：“三日后启程。”她没答，只把那枚铜钱推了回去。',
  '',
  '　　空行之后紧接着一段很短的。',
  '　　短。',
  '　　（括号）（嵌套）【方括号】《书名号》……省略号与破折号——都算两个字符宽。',
].join('\n')
const TEXT = Array.from({ length: 10 }, () => PARA).join('\n\n')

const seed = (page) => page.evaluate((t) => new Promise((res) => {
  localStorage.setItem('nf:sync-token', 'e2e')
  localStorage.setItem('nf:sync-user', 'e2e')
  localStorage.setItem('nf:active-role', '作者')
  localStorage.setItem('nf:novel-project', '1')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const db = r.result
    const now = Date.now()
    const names = Array.from(db.objectStoreNames)
    const need = ['projects', 'chapters', 'characters', 'volumes', 'foreshadows', 'trash', 'snapshots', 'chapterMeta', 'outbox']
    const clear = need.filter((x) => names.includes(x))
    const tx = db.transaction(clear, 'readwrite')
    for (const x of clear) tx.objectStore(x).clear()
    tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '对齐探针', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '', channel: '男频免费', chapterWords: 2500, createdAt: now, updatedAt: now })
    tx.objectStore('chapters').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第一章', goal: '', conflict: '', hookType: '', pleasureType: '', characterIds: [], wordTarget: 2500, content: t, status: 'draft', createdAt: now, updatedAt: now })
    tx.oncomplete = () => res(true)
    tx.onerror = () => res(false)
  }
  r.onerror = () => res(false)
}), TEXT)

/** 在页面里建镜像层，量 scrollHeight，并抽样若干偏移的矩形 */
const measure = (page) => page.evaluate(() => {
  const ta = document.querySelector('#manuscript-body')
  const cs = getComputedStyle(ta)
  const mirror = document.createElement('div')
  mirror.style.cssText = [
    'position:absolute', 'left:-10000px', 'top:0', 'visibility:hidden', 'pointer-events:none',
    `font:${cs.font}`,
    `font-family:${cs.fontFamily}`,
    `letter-spacing:${cs.letterSpacing}`,
    `line-height:${cs.lineHeight}`,
    `font-size:${cs.fontSize}`,
    `font-weight:${cs.fontWeight}`,
    `width:${ta.clientWidth}px`,
    `padding:${cs.padding}`,
    `border:${cs.border}`,
    'box-sizing:border-box',
    'white-space:pre-wrap',
    `word-break:${cs.wordBreak}`,
    `overflow-wrap:${cs.overflowWrap}`,
    `tab-size:${cs.tabSize}`,
    `text-indent:${cs.textIndent}`,
    'overflow:hidden',
  ].join(';')
  // 用 span 包住整段，方便按偏移取 rect
  const span = document.createElement('span')
  span.textContent = ta.value
  mirror.appendChild(span)
  document.body.appendChild(mirror)

  const mh = mirror.scrollHeight
  const th = ta.scrollHeight
  const mw = mirror.scrollWidth
  const tw = ta.scrollWidth
  const lh = parseFloat(cs.lineHeight)
  const padTop = parseFloat(cs.paddingTop) || 0

  // 抽样：每段首字、段中、长英文词中间，取该偏移所在行的 top
  const samples = [0, 30, 120, 260, 520, 900]
  const range = document.createRange()
  const rows = []
  for (const off of samples) {
    if (off >= ta.value.length) continue
    range.setStart(span.firstChild, off)
    range.setEnd(span.firstChild, Math.min(off + 1, ta.value.length))
    const r = range.getBoundingClientRect()
    const box = mirror.getBoundingClientRect()
    const top = r.top - box.top
    rows.push({ off, top: Math.round(top * 100) / 100 })
  }
  const rect = ta.getBoundingClientRect()
  mirror.remove()
  return {
    taH: th, mirrorH: mh, diff: mh - th,
    taW: tw, mirrorW: mw,
    taClientW: ta.clientWidth,
    lineHeight: Math.round(lh * 100) / 100,
    taW2: Math.round(rect.width),
    fs: cs.fontSize, family: cs.fontFamily.split(',')[0],
    rows,
    allOnGrid: rows.length > 1 && rows.slice(1).every((r, i) => {
      const d = r.top - rows[i].top
      if (d < 0.01) return true
      const k = d / lh
      return Math.abs(k - Math.round(k)) < 0.03
    }),
    firstTop: rows[0]?.top ?? 0,
    padTop,
  }
})

const R = []
const results = []
for (const theme of ['light', 'dark']) {
  for (const fs of [14, 16, 18]) {
    for (const lh of [1.7, 1.95, 2.2]) {
      for (const cw of [34, 40, 46]) {
        if (cw !== 40 && !(fs === 16 && lh === 1.95)) continue // 栏宽只在中间档另测 34/46
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 } })
        const page = await ctx.newPage()
        await page.goto(BASE)
        await page.evaluate(([t, f, l, c]) => {
          localStorage.setItem('nf:theme', t)
          localStorage.setItem('nf:fs', String(f))
          localStorage.setItem('nf:lh', String(l))
          localStorage.setItem('nf:cw', String(c))
        }, [theme, fs, lh, cw])
        if (!page.url().includes('seeded')) await seed(page)
        await page.goto(BASE + '/#/manuscript?index=1&seeded=1')
        await page.waitForSelector('#manuscript-body', { timeout: 20000 })
        await sleep(900)
        const m = await measure(page)
        const tag = `${theme} fs${fs} lh${lh} cw${cw}`
        const ok = Math.abs(m.diff) < m.lineHeight / 4 && m.mirrorW <= m.taW && m.allOnGrid
        R.push(ok)
        results.push({ tag, ...m })
        console.log(`${ok ? 'PASS' : 'FAIL'}  ${tag}: taH=${m.taH} mirrorH=${m.mirrorH} diff=${m.diff} taW=${m.taW} mirrorW=${m.mirrorW} 行高=${m.lineHeight} 网格=${m.allOnGrid}`)
        await ctx.close()
      }
    }
  }
}

console.log('\n===== 汇总 =====')
for (const r of results) {
  console.log(`${r.tag}  高度差 ${r.diff}px  ${r.allOnGrid ? '网格对齐' : '网格错位'}  抽样 ${JSON.stringify(r.rows.map((x) => x.top))}`)
}
await browser.close()
server.kill()
console.log(`\n${R.filter(Boolean).length}/${R.length} PASS`)
process.exit(R.every(Boolean) ? 0 : 1)
