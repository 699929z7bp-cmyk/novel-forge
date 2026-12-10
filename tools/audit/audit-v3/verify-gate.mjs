import { chromium } from 'playwright'

const EXE = 'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe'
const BASE = 'http://localhost:4173'
const browser = await chromium.launch({ headless: true, executablePath: EXE })

// 场景 A：本机有书、无 token → 应进项目库
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message.slice(0, 120)))
await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(700)
await page.evaluate(async () => {
  localStorage.removeItem('nf:sync-token')
  localStorage.removeItem('nf:sync-user')
  const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
  const tx = db.transaction(['projects'], 'readwrite')
  tx.objectStore('projects').put({ id: 7, gid: crypto.randomUUID(), title: '本机书-离线', genreGroup: '都市', subGenres: [], tags: ['日常'], pitch: 'x', channel: '男频', targetWords: 100000, chapterWords: 2000, dailyWords: 6000, stockWords: 0, startDate: '2026-01-01', createdAt: Date.now(), updatedAt: Date.now() })
  await new Promise((res) => { tx.oncomplete = res })
  db.close()
})
await page.goto(BASE + '/#/projects', { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(1200)
const A = await page.evaluate(() => ({
  hash: location.hash,
  hasBook: document.body.innerText.includes('本机书-离线'),
  articles: document.querySelectorAll('article').length,
}))
await page.screenshot({ path: 'tools/audit/audit-v3/shots/gate-fixed.png' })

// 场景 B：全新 profile（空库、无 token）→ 应留登录页
const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page2 = await ctx2.newPage()
await page2.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await page2.waitForTimeout(1200)
const B = await page2.evaluate(() => ({
  hash: location.hash,
  isLogin: /登录|注册/.test(document.body.innerText.slice(0, 120)),
  articles: document.querySelectorAll('article').length,
}))
await page2.screenshot({ path: 'tools/audit/audit-v3/shots/gate-empty.png' })

console.log(JSON.stringify({ A, B, errors }, null, 2))
await browser.close()



