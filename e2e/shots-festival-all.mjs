import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PORT = 4296
const BASE = `http://127.0.0.1:${PORT}`
const out = 'C:\\Users\\Administrator\\Doubao\\chats\\2026-12-25\\new-chat-1'
const { chromium } = await import(pathToFileURL(path.join(root, 'node_modules', 'playwright', 'index.mjs')).href)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const server = spawn(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
for (let i = 0; i < 80; i++) { try { if ((await fetch(BASE)).ok) break } catch {} await sleep(250) }
process.on('exit', () => server.kill())

const browser = await chromium.launch({ headless: true, executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe' })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 }, deviceScaleFactor: 1 })
await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
const page = await ctx.newPage()
await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await page.evaluate(async () => {
  localStorage.setItem('nf:theme', 'light')
  localStorage.setItem('nf:active-role', '作者')
  localStorage.setItem('nf:sync-token', 's-fake-token')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
  const now = Date.now()
  await new Promise((res) => { const tx = db.transaction(['projects'], 'readwrite'); tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '青蚨记', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '', channel: '男频免费', targetWords: 800000, chapterWords: 2000, dailyWords: 4000, stockWords: 0, startDate: '2026-01-01', createdAt: now, updatedAt: now }); tx.oncomplete = res })
  await new Promise((res) => { const tx = db.transaction(['terms'], 'readwrite'); const s = tx.objectStore('terms'); for (let i = 1; i <= 8; i++) s.put({ id: i, projectId: 1, name: `专名0${i}·青云宗`, type: '地名', aliases: [], definition: '这是定义，用来量摘要。', revealVolume: 1, note: '', lifecycle: '在用', order: i, createdAt: now + i, updatedAt: now + i }); tx.oncomplete = res })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await sleep(2200)
const enter = page.getByRole('button', { name: '进入工作台' })
if (await enter.count()) { await enter.click(); await sleep(1200) }
await page.goto(`${BASE}/#/overview`, { waitUntil: 'domcontentloaded' })
await sleep(1600)

const ids = ['spring', 'lantern', 'dragon', 'qixi', 'midautumn', 'national', 'newyear', 'christmas', 'valentine']
const rows = []
for (const id of ids) {
  await page.evaluate((f) => localStorage.setItem('nf:festival-preview', f), id)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await sleep(3200)
  const info = await page.evaluate(() => {
    const html = document.documentElement
    const ov = document.querySelector('.fest-overlay')
    const hdr = document.querySelector('.hdr-paper')
    const rect = (sel) => {
      const el = document.querySelector(sel)
      if (!el) return null
      const r = el.getBoundingClientRect()
      return [Math.round(r.top), Math.round(r.left), Math.round(r.width), Math.round(r.height)]
    }
    const cnt = (sel) => document.querySelectorAll(sel).length
    const afterBg = hdr ? getComputedStyle(hdr, '::after').backgroundImage : ''
    return {
      festival: html.getAttribute('data-festival'),
      brand: getComputedStyle(html).getPropertyValue('--color-brand').trim(),
      festA: getComputedStyle(html).getPropertyValue('--fest-a').trim(),
      overlayZ: ov ? getComputedStyle(ov).zIndex : null,
      headerLine: afterBg !== 'none' && afterBg !== '',
      markRing: document.querySelector('[data-fest=mark]') ? getComputedStyle(document.querySelector('[data-fest=mark]')).boxShadow !== 'none' : null,
      badge: document.querySelector('.fest-badge')?.textContent ?? null,
      hang: cnt('.fest-hang-lantern') + cnt('.fest-flag'),
      hangTop: rect('.fest-hang')?.[0] ?? null,
      lights: cnt('.fest-light'),
      flakes: cnt('.fest-snow-layer .fest-particle'),
      cloud: cnt('.fest-cloud'),
      milkyway: cnt('.fest-milkyway'),
      ribbon: cnt('.fest-ribbon'),
      hearts: cnt('.fest-heart'),
      stars: cnt('.fest-star'),
      moonTop: rect('.fest-moon')?.[0] ?? null,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }
  })
  rows.push(info)
  await page.screenshot({ path: path.join(out, `fest-all-${id}.png`) })
}
console.log(JSON.stringify(rows, null, 1))

for (const id of ['spring', 'midautumn']) {
  await page.evaluate((f) => localStorage.setItem('nf:festival-preview', f), id)
  await page.setViewportSize({ width: 960, height: 620 })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await sleep(1400)
  const o = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  console.log('960', id, 'overflowX', o)
  await page.screenshot({ path: path.join(out, `fest-all-960-${id}.png`) })
}

await browser.close(); server.kill()
