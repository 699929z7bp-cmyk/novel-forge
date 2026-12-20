/**
 * 正文页三档截图（第 3 批 3-3）：1440 / 1280 / 960 × 浅色 / 深色，存 docs/shots/
 * 用法：node e2e/shots-manuscript.mjs   （需先 npm run build）
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync, mkdirSync } from 'node:fs'

const root = path.resolve(import.meta.dirname, '..')
const OUT = path.join(root, 'docs', 'shots')
mkdirSync(OUT, { recursive: true })
const PORT = Number(process.env.NF_SHOT_PORT ?? 4239)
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

const LONG = Array.from({ length: 12 }, () => '他推开窗，雪落在青石阶上，一层一层，很快就把脚印盖住了。檐下的风铃响了两声，像有人在很远的地方喊他的名字。').join('\n\n')
const seed = (page, text, theme) => page.evaluate(([t, th]) => new Promise((res) => {
  localStorage.setItem('nf:sync-token', 'e2e')
  localStorage.setItem('nf:sync-user', 'e2e')
  localStorage.setItem('nf:active-role', '作者')
  localStorage.setItem('nf:novel-project', '1')
  localStorage.setItem('nf:theme', th)
  localStorage.removeItem('nf:aside')
  localStorage.removeItem('nf:aside-w')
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
    tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '雪落青石', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '', channel: '男频免费', chapterWords: 2500, createdAt: now, updatedAt: now })
    tx.objectStore('volumes').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第一卷 · 雪夜', createdAt: now, updatedAt: now })
    for (let i = 1; i <= 6; i++) {
      tx.objectStore('chapters').put({
        id: i, gid: crypto.randomUUID(), projectId: 1, index: i,
        title: ['雪夜归人', '檐下风铃', '旧债', '断桥', '北上的车', '火盆边'][i - 1],
        goal: '目标', conflict: '', hookType: '', pleasureType: '', characterIds: [],
        wordTarget: i <= 2 ? 2500 : (i <= 5 ? 2000 : 1500),
        content: i <= 4 ? (i === 2 ? t : t.slice(0, 220)) : '',
        status: i <= 2 ? 'draft' : i === 3 ? 'review' : 'done',
        createdAt: now, updatedAt: now,
      })
    }
    tx.oncomplete = () => res(true)
    tx.onerror = () => res(false)
  }
  r.onerror = () => res(false)
}), [text, theme])

const shots = []
for (const [w, h] of [[1440, 900], [1366, 768], [1280, 840], [960, 620]]) {
  for (const theme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 })
    const page = await ctx.newPage()
    await page.goto(BASE)
    await seed(page, LONG, theme)
    await page.goto(BASE + '/#/manuscript?index=2')
    await page.waitForSelector('textarea[aria-label="正文编辑区"]', { timeout: 20000 })
    await sleep(1200)
    const file = path.join(OUT, `manuscript-${w}-${theme}.png`)
    await page.screenshot({ path: file })
    shots.push(`${path.basename(file)}  ${(await page.evaluate(() => Math.round(document.querySelector('textarea[aria-label="正文编辑区"]').getBoundingClientRect().width)))}px 正文`)
    console.log('shot', file)
    await ctx.close()
  }
}

await browser.close()
server.kill()
console.log('\n' + shots.join('\n'))
