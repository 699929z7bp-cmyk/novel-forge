import { chromium } from 'playwright'
const EXE = 'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe'
const BASE = 'http://localhost:4173'

const browser = await chromium.launch({ headless: true, executablePath: EXE })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await ctx.newPage()
page.on('pageerror', (e) => console.log('[pageerror]', e.message))
await page.addInitScript(() => {
  localStorage.setItem('nf:sync-token', 'audit-fake-token')
  localStorage.setItem('nf:sync-user', 'audit')
})
await page.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(1500)

const seeded = await page.evaluate(async () => {
  const t0 = performance.now()
  const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
  const stores = ['projects', 'chapters', 'characters', 'volumes', 'relations', 'foreshadows', 'terms', 'opsDaily', 'retention']
  const tx = db.transaction(stores, 'readwrite')
  const now = Date.now()
  const S = ['他抬起手，那口破钟忽然响了一声。', '风从门缝里灌进来，没有人再说话。', '少年转身，看向远处的山门。']
  let s = 4242
  const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff }
  const pick = (a) => a[Math.floor(rnd() * a.length)]
  const mk = (words) => { const o = []; let n = 0; while (n < words) { const l = pick(S); o.push(l); n += l.length; if (o.length % 6 === 0) o.push('\n') } return o.join('') }
  tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '审查-2000章', genreGroup: '玄幻', subGenres: ['东方玄幻'], tags: ['升级'], pitch: 'x', channel: '男频', targetWords: 4000000, chapterWords: 2000, dailyWords: 6000, stockWords: 0, startDate: '2026-01-01', createdAt: now, updatedAt: now })
  for (let i = 1; i <= 2000; i++) {
    tx.objectStore('chapters').put({ id: 10000 + i, gid: crypto.randomUUID(), projectId: 1, index: i, title: `第${i}章 试炼`, goal: `第${i}章目标`, conflict: '冲突', hookType: '悬念', pleasureType: '打脸', characterIds: [], wordTarget: 2000, content: mk(2000), status: 'done', storyDay: i, writtenAt: now, createdAt: now, updatedAt: now })
  }
  await new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error) })
  const counts = {}
  for (const n of stores) {
    counts[n] = await new Promise((res) => { const r = db.transaction(n).objectStore(n).count(); r.onsuccess = () => res(r.result) })
  }
  db.close()
  return { ms: Math.round(performance.now() - t0), counts }
})
console.log('SEED:', JSON.stringify(seeded))

await page.evaluate(() => localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 })))
const t = Date.now()
await page.goto(`${BASE}/#/overview`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(2000)
console.log('AFTER 2s body:', (await page.evaluate(() => document.body.innerText)).slice(-500))
await page.waitForTimeout(10000)
console.log('AFTER 12s has 创作总览:', await page.evaluate(() => document.body.innerText.includes('创作总览')), 'elapsed', Date.now() - t)
await page.screenshot({ path: 'tools/audit/audit-v3/shots/diag-2000.png' })
await browser.close()
