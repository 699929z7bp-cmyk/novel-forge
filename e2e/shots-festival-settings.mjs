import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PORT = 4297
const BASE = `http://127.0.0.1:${PORT}`
const out = 'C:\\Users\\Administrator\\Doubao\\chats\\2026-12-25\\new-chat-1'
const { chromium } = await import(pathToFileURL(path.join(root, 'node_modules', 'playwright', 'index.mjs')).href)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const server = spawn(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
for (let i = 0; i < 80; i++) { try { if ((await fetch(BASE)).ok) break } catch {} await sleep(250) }
process.on('exit', () => server.kill())

const browser = await chromium.launch({ headless: true, executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe' })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 })
await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
const page = await ctx.newPage()
await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await page.evaluate(async () => {
  localStorage.setItem('nf:theme', 'light')
  localStorage.setItem('nf:active-role', '作者')
  localStorage.setItem('nf:sync-token', 's-fake-token')
  localStorage.removeItem('nf:festival-preview')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
  const now = Date.now()
  await new Promise((res) => { const tx = db.transaction(['projects'], 'readwrite'); tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '青蚨记', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '', channel: '男频免费', targetWords: 800000, chapterWords: 2000, dailyWords: 4000, stockWords: 0, startDate: '2026-01-01', createdAt: now, updatedAt: now }); tx.oncomplete = res })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await sleep(2200)
const enter = page.getByRole('button', { name: '进入工作台' })
if (await enter.count()) { await enter.click(); await sleep(1200) }
await page.goto(`${BASE}/#/settings`, { waitUntil: 'domcontentloaded' })
await sleep(1500)
await page.getByRole('tab', { name: /写作偏好/ }).click()
await sleep(900)
await page.evaluate(() => {
  const el = document.querySelector('[data-testid="nf-fest-preview-christmas"]')
  el?.scrollIntoView({ block: 'center' })
})
await sleep(400)
await page.screenshot({ path: path.join(out, 'fest-settings-1280.png') })

// 点「中秋」，看设置页与页头是否同时换装
await page.click('[data-testid="nf-fest-preview-midautumn"]')
await sleep(900)
const st = await page.evaluate(() => ({
  festival: document.documentElement.getAttribute('data-festival'),
  badge: document.querySelector('.fest-badge')?.textContent ?? null,
  chipSel: document.querySelector('[data-testid="nf-fest-preview-midautumn"]')?.className.includes('border-brand'),
}))
console.log('after-pick', JSON.stringify(st))
await page.screenshot({ path: path.join(out, 'fest-settings-1280-midautumn.png') })

// 关掉总开关，装饰应整层消失
await page.click('[data-testid="nf-fest-toggle"]')
await sleep(700)
const off = await page.evaluate(() => ({
  festival: document.documentElement.getAttribute('data-festival'),
  overlay: !!document.querySelector('.fest-overlay'),
}))
console.log('off', JSON.stringify(off))
await page.click('[data-testid="nf-fest-toggle"]')
await sleep(500)
await page.click('[data-testid="nf-fest-preview-auto"]')
await sleep(600)
const auto = await page.evaluate(() => document.documentElement.getAttribute('data-festival'))
console.log('auto', auto)

await page.setViewportSize({ width: 960, height: 760 })
await sleep(700)
await page.screenshot({ path: path.join(out, 'fest-settings-960.png') })

await browser.close(); server.kill()
