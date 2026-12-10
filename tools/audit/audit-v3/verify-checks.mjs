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
  tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: 'A8 总览校验', genreGroup: '玄幻', subGenres: ['东方玄幻'], tags: ['升级', '热血', '系统'], pitch: '一个只会数数的少年，把天下数明白了。', channel: '男频免费', targetWords: 1000000, chapterWords: 2000, dailyWords: 6000, stockWords: 0, startDate: '2026-01-01', createdAt: Date.now(), updatedAt: Date.now() })
  for (const c of b) tx.objectStore('chapters').put({ ...c, projectId: 1 })
  await new Promise((res) => { tx.oncomplete = res })
  db.close()
}, book)
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('article')
await page.locator('article').first().click()
await page.waitForTimeout(1500)

const measure = async (label, hash) => {
  await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(800)
  const t0 = Date.now()
  await page.evaluate(async () => {
    window.__tasks = []
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__tasks.push(+e.duration.toFixed(1)) }).observe({ type: 'longtask', buffered: true })
  })
  await page.evaluate((h) => { location.hash = h }, hash)
  // 等首屏出现（进总览是 → 有内容；setup 是 → 有表单）
  await page.waitForFunction(() => document.body.innerText.length > 200, null, { timeout: 15000 })
  await page.waitForTimeout(400)
  const tasks = await page.evaluate(() => window.__tasks)
  return { label, untilFirstPaintMs: Date.now() - t0, longTasks: tasks, maxTaskMs: tasks.length ? Math.max(...tasks) : 0, sumTaskMs: tasks.length ? +(tasks.reduce((a, b) => a + b, 0).toFixed(1)) : 0 }
}

await page.evaluate(() => { window.__tasks = [] })
await page.goto(${BASE}/#/overview, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(3500)
const deep = await page.evaluate(() => { const t = document.body.innerText; return { tasks: window.__tasks, checkText: (t.match(/[^\n]*校验中…[^\n]*/) || t.match(/[^\n]*\b条\b[^\n]*/) || ['(无)'])[0], clean: (t.match(/[^\n]*干净[^\n]*/) || [''])[0] } })
await page.evaluate(() => { window.__tasks = [] })
await page.goto(`${BASE}/#/overview`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(3500)
const deep = await page.evaluate(() => { const t = document.body.innerText; return { tasks: window.__tasks, checkText: (t.match(/[^\n]*校验中…[^\n]*/) || t.match(/[^\n]*条[^\n]*/) || ['(无)'])[0] } })
const overview = await measure('总览', '#/overview')
const setup = await measure('对照：选题', '#/setup')
console.log(JSON.stringify({ deep, overview, setup }, null, 2))
await page.screenshot({ path: 'tools/audit/audit-v3/shots/p2-08-overview.png' })
await browser.close()


