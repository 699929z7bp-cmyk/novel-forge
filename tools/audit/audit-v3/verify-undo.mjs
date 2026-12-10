import { chromium } from 'playwright'

const EXE = 'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe'
const BASE = 'http://localhost:4173'
const browser = await chromium.launch({ headless: true, executablePath: EXE })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message.slice(0, 140)))

await page.addInitScript(() => {
  localStorage.setItem('nf:sync-token', 'audit-fake')
  localStorage.setItem('nf:sync-user', 'audit')
})
await page.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(600)
await page.evaluate(async () => {
  const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
  const tx = db.transaction(['projects', 'chapters'], 'readwrite')
  tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '撤销测试', genreGroup: '都市', subGenres: [], tags: ['日常'], pitch: 'x', channel: '男频', targetWords: 100000, chapterWords: 2000, dailyWords: 6000, stockWords: 0, startDate: '2026-01-01', createdAt: Date.now(), updatedAt: Date.now() })
  tx.objectStore('chapters').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第1章', goal: '', conflict: '', hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, content: '', status: 'draft', createdAt: Date.now(), updatedAt: Date.now() })
  await new Promise((res) => { tx.oncomplete = res })
  db.close()
})
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('article')
await page.locator('article').first().getByText('总览').click()
await page.waitForTimeout(800)
await page.goto(`${BASE}/#/manuscript`, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('textarea')
await page.locator('textarea').click()

// 打 60 个字（每个字一次 input，等价 60 步）
await page.keyboard.type('甲乙丙丁戊己庚辛壬癸'.repeat(6), { delay: 12 })
const before = await page.locator('textarea').inputValue()
const lenBefore = [...before].length

// 连按 50 次 Ctrl+Z
for (let i = 0; i < 50; i++) {
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(30)
}
const after = await page.locator('textarea').inputValue()
const lenAfter = [...after].length

// 等自动保存把撤销后的内容落库
await page.waitForTimeout(600)
const stored = await page.evaluate(async () => {
  const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
  const q = db.transaction('chapters').objectStore('chapters').get(1)
  return new Promise((res) => { q.onsuccess = () => res([...(q.result?.content ?? '')].length) })
})
await page.screenshot({ path: 'tools/audit/audit-v3/shots/p1-05-undo.png' })
console.log(JSON.stringify({ lenBefore, lenAfter, undoSteps: lenBefore - lenAfter, stored, errors }, null, 2))
await browser.close()
