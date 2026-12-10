import { chromium } from 'playwright'

const EXE = 'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe'
const BASE = 'http://localhost:4173'

const browser = await chromium.launch({ headless: true, executablePath: EXE })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
await ctx.addInitScript(() => {
  localStorage.setItem('nf:sync-token', 'audit-fake-token')
  localStorage.setItem('nf:sync-user', 'audit')
})
await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())

const A = await ctx.newPage()
await A.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await A.waitForTimeout(600)
await A.evaluate(async () => {
  const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
  const tx = db.transaction(['projects', 'chapters'], 'readwrite')
  tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '双窗口字数', genreGroup: '玄幻', subGenres: ['东方玄幻'], tags: ['升级', '热血', '系统'], pitch: '一个只会数数的少年，把天下数明白了。', channel: '男频免费', targetWords: 200000, chapterWords: 2000, dailyWords: 6000, stockWords: 0, startDate: '2026-01-01', createdAt: Date.now(), updatedAt: Date.now() })
  tx.objectStore('chapters').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第一章', content: '一二三四五', status: 'draft', hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, goal: '', conflict: '', createdAt: Date.now(), updatedAt: Date.now() })
  await new Promise((res) => { tx.oncomplete = res })
  db.close()
})
await A.reload({ waitUntil: 'domcontentloaded' })
await A.waitForSelector('article')
await A.locator('article').first().click()
await A.waitForTimeout(900)

const B = await ctx.newPage()
await B.goto(`${BASE}/#/overview`, { waitUntil: 'domcontentloaded' })
await B.waitForTimeout(1500)

const sideWords = (p) =>
  p.evaluate(() => {
    const a = document.querySelector('a[href="#/overview"]')
    const m = (a?.innerText || '').match(/([\d,]+)\s*字/)
    return m ? Number(m[1].replace(/,/g, '')) : null
  })

const before = { A: await sideWords(A), B: await sideWords(B) }

// A 页写 5 个字；B 页不刷新，看侧栏跟不跟
await A.goto(`${BASE}/#/manuscript`, { waitUntil: 'domcontentloaded' })
await A.waitForTimeout(700)
const opt = A.locator('[role="listbox"] [role="option"]').first()
if (await opt.count()) await opt.click()
await A.waitForTimeout(500)
const ta = A.locator('textarea').first()
await ta.click()
await ta.press('End')
await ta.type('甲乙丙丁戊', { delay: 25 })
await A.waitForTimeout(1200)

const after = { A: await sideWords(A), B: await sideWords(B) }
await B.screenshot({ path: 'tools/audit/audit-v3/shots/p3-13-two-windows.png' })
console.log(JSON.stringify({ before, after, expect: 15 }, null, 2))
await browser.close()
