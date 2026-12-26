import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PORT = 4294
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
const info = await page.evaluate(() => {
  const html = document.documentElement
  const ov = document.querySelector('.fest-overlay')
  const cs = ov ? getComputedStyle(ov) : null
  return {
    festival: html.getAttribute('data-festival'),
    brand: getComputedStyle(html).getPropertyValue('--color-brand').trim(),
    gold: getComputedStyle(html).getPropertyValue('--fest-gold').trim(),
    overlayZ: cs?.zIndex,
    lights: document.querySelectorAll('.fest-light').length,
    flakes: document.querySelectorAll('.fest-snow-layer .fest-particle').length,
    badge: document.querySelector('.fest-badge')?.textContent ?? null,
    bodyOverflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }
})
console.log('light', JSON.stringify(info))
await page.screenshot({ path: path.join(out, 'fest-light.png') })

await page.evaluate(() => localStorage.setItem('nf:theme', 'dark'))
await page.reload({ waitUntil: 'domcontentloaded' })
await sleep(1800)
await page.screenshot({ path: path.join(out, 'fest-dark.png') })
await page.setViewportSize({ width: 960, height: 620 })
await sleep(700)
await page.screenshot({ path: path.join(out, 'fest-960.png') })

await browser.close(); server.kill()
