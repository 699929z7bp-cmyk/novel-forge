import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PORT = 4301
const BASE = `http://127.0.0.1:${PORT}`
const { chromium } = await import(pathToFileURL(path.join(root, 'node_modules', 'playwright', 'index.mjs')).href)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const server = spawn(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
for (let i = 0; i < 80; i++) { try { if ((await fetch(BASE)).ok) break } catch {} await sleep(250) }
process.on('exit', () => server.kill())
const browser = await chromium.launch({ headless: true, executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe' })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 } })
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
})
await page.reload({ waitUntil: 'domcontentloaded' })
await sleep(2200)
const enter = page.getByRole('button', { name: '进入工作台' })
if (await enter.count()) { await enter.click(); await sleep(1200) }
await page.goto(`${BASE}/#/overview`, { waitUntil: 'domcontentloaded' })
await sleep(1400)

for (const id of ['christmas', 'qixi', 'national']) {
  await page.evaluate((f) => localStorage.setItem('nf:festival-preview', f), id)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await sleep(3000)
  const info = await page.evaluate(() => {
    const rect = (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] }
    const flakes = Array.from(document.querySelectorAll('.fest-snow-layer .fest-particle'))
    const visible = flakes.filter((f) => { const r = f.getBoundingClientRect(); return r.top > 56 && r.top < 840 })
    const river = document.querySelector('.fest-river')
    const hero = document.querySelector('.fest-hero-star')
    const bridge = document.querySelector('.fest-bridge i')
    const burst = document.querySelector('.fest-burst')
    return {
      flakes: flakes.length,
      flakesInView: visible.length,
      firstFlake: flakes[0] ? { rect: rect(flakes[0]), op: getComputedStyle(flakes[0]).opacity, clip: getComputedStyle(flakes[0]).clipPath.slice(0, 40), size: getComputedStyle(flakes[0]).getPropertyValue('--size') } : null,
      river: river ? rect(river) : null,
      riverOpacity: river ? getComputedStyle(document.querySelector('.fest-river-band')).opacity : null,
      riverStars: document.querySelectorAll('.fest-river-star').length,
      hero: hero ? rect(hero) : null,
      bridge: bridge ? rect(bridge) : null,
      burst: burst ? { rect: rect(burst), op: getComputedStyle(burst).opacity, shadow: getComputedStyle(burst).boxShadow.slice(0, 60) } : null,
    }
  })
  console.log(id, JSON.stringify(info))
}
await browser.close(); server.kill()
