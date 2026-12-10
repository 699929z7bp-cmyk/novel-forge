import { chromium } from 'playwright'
const EXE = 'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe'
const BASE = 'http://localhost:4173'
const browser = await chromium.launch({ headless: true, executablePath: EXE })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await ctx.newPage()
await page.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(700)
// 造一本本地书，但不放任何 token
await page.evaluate(async () => {
  localStorage.removeItem('nf:sync-token'); localStorage.removeItem('nf:sync-user')
  const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
  const tx = db.transaction(['projects'], 'readwrite')
  tx.objectStore('projects').put({ id: 7, gid: crypto.randomUUID(), title: '本机书-离线', genreGroup: '都市', subGenres: [], tags: ['日常'], pitch: 'x', channel: '男频', targetWords: 100000, chapterWords: 2000, dailyWords: 6000, stockWords: 0, startDate: '2026-01-01', createdAt: Date.now(), updatedAt: Date.now() })
  await new Promise((res) => { tx.oncomplete = res })
  db.close()
})
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForTimeout(1500)
const r = await page.evaluate(() => ({
  hash: location.hash,
  head: document.body.innerText.slice(0, 200).replace(/\n/g, ' | '),
  hasLocalBook: document.body.innerText.includes('本机书-离线'),
  token: localStorage.getItem('nf:sync-token'),
}))
console.log(JSON.stringify(r, null, 2))
await page.screenshot({ path: 'tools/audit/audit-v3/shots/gate-offline.png' })
await browser.close()
