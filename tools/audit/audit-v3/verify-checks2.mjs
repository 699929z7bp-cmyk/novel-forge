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
await page.waitForTimeout(1200)

// 进总览并把校验跑完，看这一次到底占了多久主线程
await page.evaluate(() => {
  window.__tasks = []
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__tasks.push(+e.duration.toFixed(1)) }).observe({ type: 'longtask', buffered: true })
})
const t0 = Date.now()
await page.evaluate(() => { location.hash = '#/overview' })
await page.waitForFunction(() => document.body.innerText.includes('总览') || document.body.innerText.length > 300, null, { timeout: 15000 })
await page.waitForTimeout(3500)
const entry = await page.evaluate(() => ({ tasks: window.__tasks }))
const entryMs = Date.now() - t0
const txt = await page.evaluate(() => {
  const t = document.body.innerText
  return { checkState: (t.match(/[^\n]*校验中…[^\n]*/) || ['(校验已完成，无「校验中」)'])[0], lines: t.split('\n').filter((x) => /\b条\b|干净|待写正文/.test(x)).slice(0, 4) }
})
await page.screenshot({ path: 'tools/audit/audit-v3/shots/p2-08-overview.png' })
console.log(JSON.stringify({ entryMs, ...entry, ...txt }, null, 2))
await browser.close()
