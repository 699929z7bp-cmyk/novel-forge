import { chromium } from 'playwright'

const EXE = 'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe'
const BASE = 'http://localhost:4173'
const browser = await chromium.launch({ headless: true, executablePath: EXE })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await ctx.newPage()
await page.addInitScript(() => {
  localStorage.setItem('nf:sync-token', 'audit-fake')
  localStorage.setItem('nf:sync-user', 'audit')
})
await page.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(700)
await page.evaluate(async () => {
  const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
  const tx = db.transaction(['projects'], 'readwrite')
  // 除标签只有 2 个外，其余五项都满足
  tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '选题门槛测试', genreGroup: '玄幻', subGenres: ['东方玄幻'], tags: ['升级', '热血'], pitch: '落魄少年靠一口破钟翻身，先把宗门踩在脚下，再去京城讨个说法。', channel: '男频免费', targetWords: 1000000, chapterWords: 2600, dailyWords: 6000, stockWords: 0, startDate: '2026-01-01', createdAt: Date.now(), updatedAt: Date.now() })
  await new Promise((res) => { tx.oncomplete = res })
  db.close()
})
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('article')
await page.locator('article').first().getByText('总览').click()
await page.waitForTimeout(700)
await page.goto(`${BASE}/#/setup`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(900)
const r = await page.evaluate(() => {
  const t = document.body.innerText
  return {
    cta: /去②验证/.test(t),
    tagLine: (t.match(/标签 3–5 个[^\n]*/) || [''])[0],
    hardLine: (t.match(/硬约束：[^\n]*/) || [''])[0],
    chapterWordsField: (t.match(/单章字数[^\n]*/) || [''])[0],
  }
})
await page.screenshot({ path: 'tools/audit/audit-v3/shots/p1-06-setup-gate.png' })
console.log(JSON.stringify(r, null, 2))
await browser.close()
