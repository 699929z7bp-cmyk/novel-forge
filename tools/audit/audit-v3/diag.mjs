import { chromium } from 'playwright'

const EXE = 'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe'
const BASE = 'http://localhost:4173'

const browser = await chromium.launch({ headless: true, executablePath: EXE })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await ctx.newPage()
page.on('console', (m) => console.log('[console]', m.type(), m.text().slice(0, 200)))
page.on('pageerror', (e) => console.log('[pageerror]', e.message))
await page.addInitScript(() => {
  localStorage.setItem('nf:sync-token', 'audit-fake-token')
  localStorage.setItem('nf:sync-user', 'audit')
})
await page.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(1200)
console.log('BODY1:', (await page.evaluate(() => document.body.innerText)).slice(0, 400))
const dbs = await page.evaluate(async () => {
  const list = await indexedDB.databases()
  return list
})
console.log('DBS:', JSON.stringify(dbs))
const stores = await page.evaluate(async () => {
  const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
  const names = [...db.objectStoreNames]
  const counts = {}
  for (const n of names) {
    counts[n] = await new Promise((res) => {
      const req = db.transaction(n).objectStore(n).count()
      req.onsuccess = () => res(req.result)
    })
  }
  db.close()
  return { names, counts }
})
console.log('STORES:', JSON.stringify(stores))
await page.goto(`${BASE}/#/overview`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(3000)
console.log('BODY2:', (await page.evaluate(() => document.body.innerText)).slice(0, 600))
await page.screenshot({ path: 'tools/audit/audit-v3/shots/diag.png' })
await browser.close()
