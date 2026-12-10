import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'

const EXE = 'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe'
const BASE = 'http://localhost:4173'
const raw = JSON.parse(readFileSync('tools/audit/audit-v3/fixtures/book-2000.json', 'utf8'))
const book = raw.data?.chapters ?? raw.chapters ?? []

const browser = await chromium.launch({ headless: true, executablePath: EXE })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await ctx.newPage()
await page.addInitScript(() => {
  localStorage.setItem('nf:sync-token', 'audit-fake-token')
  localStorage.setItem('nf:sync-user', 'audit')
})
await page.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(600)
await page.evaluate(async (b) => {
  const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
  const tx = db.transaction(['projects', 'chapters'], 'readwrite')
  tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: 'P2-09 细纲', genreGroup: '玄幻', subGenres: ['东方玄幻'], tags: ['升级', '热血', '系统'], pitch: '一个只会数数的少年，把天下数明白了。', channel: '男频免费', targetWords: 1000000, chapterWords: 2000, dailyWords: 6000, stockWords: 0, startDate: '2026-01-01', createdAt: Date.now(), updatedAt: Date.now() })
  for (const c of b) tx.objectStore('chapters').put({ ...c, projectId: 1 })
  await new Promise((res) => { tx.oncomplete = res })
  db.close()
}, book)
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('article')
await page.locator('article').first().click()
await page.waitForTimeout(1200)

await page.evaluate(() => {
  window.__tasks = []
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__tasks.push(+e.duration.toFixed(1)) }).observe({ type: 'longtask', buffered: true })
})
const t0 = Date.now()
await page.evaluate(() => { location.hash = '#/chapters' })
await page.waitForFunction(() => !!document.querySelector('table tbody tr'), null, { timeout: 20000 })
const firstRowMs = Date.now() - t0
await page.waitForTimeout(1200)
const m = await page.evaluate(() => {
  const table = document.querySelector('table')
  return {
    rows: table ? table.querySelectorAll('tbody tr').length : 0,
    controls: document.querySelectorAll('input, select, textarea').length,
    tasks: window.__tasks,
    maxTaskMs: window.__tasks.length ? Math.max(...window.__tasks) : 0,
  }
})
await page.screenshot({ path: 'tools/audit/audit-v3/shots/p2-09-chapters.png' })
console.log(JSON.stringify({ firstRowMs, ...m }, null, 2))
await browser.close()
