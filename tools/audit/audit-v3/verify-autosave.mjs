import { chromium } from 'playwright'

const EXE = 'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe'
const BASE = 'http://localhost:4173'
const browser = await chromium.launch({ headless: true, executablePath: EXE })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await ctx.newPage()
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 120)))

await page.addInitScript(() => {
  localStorage.setItem('nf:sync-token', 'audit-fake')
  localStorage.setItem('nf:sync-user', 'audit')
})
await page.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(600)
await page.evaluate(async () => {
  const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
  const tx = db.transaction(['projects', 'chapters', 'volumes'], 'readwrite')
  tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '保存延迟-2000章', genreGroup: '玄幻', subGenres: [], tags: ['升级'], pitch: 'x', channel: '男频', targetWords: 4000000, chapterWords: 2000, dailyWords: 6000, stockWords: 0, startDate: '2026-01-01', createdAt: Date.now(), updatedAt: Date.now() })
  for (let v = 1; v <= 5; v++) tx.objectStore('volumes').put({ id: v, gid: crypto.randomUUID(), projectId: 1, index: v, title: `第${v}卷`, goal: '', conflict: '', climax: '', hook: '' })
  for (let i = 1; i <= 2000; i++) {
    tx.objectStore('chapters').put({ id: i, gid: crypto.randomUUID(), projectId: 1, volumeId: Math.ceil(i / 400), index: i, title: `第${i}章`, goal: '', conflict: '', hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, content: '雷云压下来，石阶上全是水。' + '少年转身。'.repeat(100), status: 'draft', createdAt: Date.now(), updatedAt: Date.now() })
  }
  await new Promise((res) => { tx.oncomplete = res })
  db.close()
})
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('article')
await page.locator('article').first().getByText('总览').click()
await page.waitForTimeout(1000)
await page.goto(`${BASE}/#/manuscript`, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('textarea')
await page.waitForTimeout(800)
await page.locator('textarea').click()

async function measure() {
  const idx = await page.evaluate(() => {
    const m = document.body.innerText.match(/第\s*(\d+)\s*章/)
    return m ? Number(m[1]) : 0
  })
  await page.keyboard.type('审校写入。', { delay: 20 })
  const tEnd = await page.evaluate(() => performance.now())
  return page.evaluate(async ([end, i2]) => {
    const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
    const get = (id) => new Promise((res) => {
      const q = db.transaction('chapters').objectStore('chapters').get(id)
      q.onsuccess = () => res(String((q.result && q.result.content) || '').length)
    })
    const base = await get(i2)
    for (let i = 0; i < 200; i++) {
      const len = await get(i2)
      if (len > base) return performance.now() - end
      await new Promise((r) => setTimeout(r, 4))
    }
    return -1
  }, [tEnd, idx])
}

const runs = []
for (let k = 0; k < 5; k++) runs.push(await measure())
runs.sort((a, b) => a - b)
console.log(JSON.stringify({ runs, median: runs[2] }, null, 2))
await browser.close()

