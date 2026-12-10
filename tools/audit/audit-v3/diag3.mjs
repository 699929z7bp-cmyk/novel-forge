import { chromium } from 'playwright'
const EXE = 'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe'
const BASE = 'http://localhost:4173'
const browser = await chromium.launch({ headless: true, executablePath: EXE })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await ctx.newPage()
page.on('pageerror', (e) => console.log('[pageerror]', e.message))
await page.addInitScript(() => {
  localStorage.setItem('nf:sync-token', 'audit-fake')
  localStorage.setItem('nf:sync-user', 'audit')
})
await page.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(1000)
await page.evaluate(async () => {
  const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
  const tx = db.transaction(['projects', 'chapters'], 'readwrite')
  for (const id of [1, 2, 3]) {
    tx.objectStore('projects').put({ id, gid: crypto.randomUUID(), title: `测试书${id}`, genreGroup: '玄幻', subGenres: [], tags: [], pitch: 'x', channel: '男频', targetWords: 100000, chapterWords: 2000, dailyWords: 6000, stockWords: 0, startDate: '2026-01-01', createdAt: Date.now() - id * 1000, updatedAt: Date.now() - id * 1000 })
    for (let i = 1; i <= 20; i++) {
      tx.objectStore('chapters').put({ id: id * 1000 + i, gid: crypto.randomUUID(), projectId: id, index: i, title: `第${i}章`, goal: '', conflict: '', hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, content: '正文'.repeat(1000), status: 'done', createdAt: Date.now(), updatedAt: Date.now() })
    }
  }
  await new Promise((res) => { tx.oncomplete = res })
  db.close()
})
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('article')
console.log('ARTICLES:', await page.locator('article').count())
console.log('CARD TITLES:', (await page.locator('article').allInnerTexts()).map((t) => t.split('\n')[0]))
await page.locator('article').nth(1).getByText('总览').click()
await page.waitForTimeout(1200)
console.log('AFTER CLICK HEADER:', (await page.evaluate(() => document.body.innerText)).slice(0, 260).replace(/\n/g, ' | '))
await browser.close()
