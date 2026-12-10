import { chromium } from 'playwright'

const EXE = 'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe'
const BASE = 'http://localhost:4173'

/** 造一个「除单章字数外六项全过」的选题，只改频道与单章字数 */
const seed = async (page, channel, chapterWords) => {
  await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(600)
  await page.evaluate(async ([ch, cw]) => {
    const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
    const tx = db.transaction(['projects'], 'readwrite')
    tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '频道口径', genreGroup: '玄幻', subGenres: ['东方玄幻'], tags: ['升级', '热血', '系统'], pitch: '落魄少年靠一口破钟翻身，先把宗门踩在脚下，再去京城讨个说法。', channel: ch, targetWords: 1000000, chapterWords: cw, dailyWords: 6000, stockWords: 0, startDate: '2026-01-01', createdAt: Date.now(), updatedAt: Date.now() })
    await new Promise((res) => { tx.oncomplete = res })
    db.close()
  }, [channel, chapterWords])
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForSelector('article')
  await page.locator('article').first().getByText('总览').click()
  await page.waitForTimeout(800)
  await page.goto(`${BASE}/#/setup`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(900)
  return page.evaluate(() => {
    const t = document.body.innerText
    return {
      cta: /去②验证/.test(t),
      checksLine: (t.match(/\d+\/\d+/) || [''])[0],
      item7: (t.match(/单章 ≤ 2500 字[^\n]*/) || ['(无此条)'])[0],
      okLine: (t.match(/[^\n]*项都过了[^\n]*/) || ['(未全过)'])[0],
    }
  })
}

const browser = await chromium.launch({ headless: true, executablePath: EXE })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
await ctx.addInitScript(() => {
  localStorage.setItem('nf:sync-token', 'audit-fake-token')
  localStorage.setItem('nf:sync-user', 'audit')
})
await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e)))

const over = await seed(page, '男频免费', 2600) // 超口径 → 应拦住
await page.screenshot({ path: 'tools/audit/audit-v3/shots/p1-06-over.png' })
const within = await seed(page, '男频免费', 2000) // 合规 → 应放行
const other = await seed(page, '女频付费', 2600) // 该频道无硬口径 → 应放行且不出第 7 条

console.log(JSON.stringify({ 超出口径: over, 合规: within, 无口径频道: other, errs }, null, 2))
await browser.close()
