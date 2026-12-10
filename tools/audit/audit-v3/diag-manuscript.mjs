import { chromium } from 'playwright'

const EXE = 'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe'
const BASE = 'http://localhost:4173'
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
await page.evaluate(async () => {
  const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
  const tx = db.transaction(['projects', 'chapters'], 'readwrite')
  tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '字数账本验收', genreGroup: '玄幻', subGenres: ['东方玄幻'], tags: ['升级', '热血', '系统'], pitch: '一个只会数数的少年，把天下数明白了。', channel: '男频免费', targetWords: 200000, chapterWords: 2000, dailyWords: 6000, stockWords: 0, startDate: '2026-01-01', createdAt: Date.now(), updatedAt: Date.now() })
  tx.objectStore('chapters').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第一章', content: '一二三四五', status: 'draft', hookType: '', createdAt: Date.now(), updatedAt: Date.now() })
  await new Promise((res) => { tx.oncomplete = res })
  db.close()
})
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('article')
await page.locator('article').first().click()
await page.waitForTimeout(1000)
await page.goto(`${BASE}/#/manuscript`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(1200)
console.log(JSON.stringify({ url: page.url(), txt: (await page.evaluate(() => document.body.innerText)).slice(0, 400), ta: await page.locator('textarea').count(), opts: await page.locator('[role="option"]').count() }, null, 2))
await page.screenshot({ path: 'tools/audit/audit-v3/shots/diag-manuscript.png' })
await browser.close()
