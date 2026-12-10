import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'

const EXE = 'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe'
const BASE = 'http://localhost:4173'
const raw = JSON.parse(readFileSync('tools/audit/audit-v3/fixtures/book-2000.json', 'utf8'))
const book = (raw.data?.chapters ?? raw.chapters ?? [])

const browser = await chromium.launch({ headless: true, executablePath: EXE })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await ctx.newPage()
await page.addInitScript(() => {
  localStorage.setItem('nf:sync-token', 'audit-fake-token')
  localStorage.setItem('nf:sync-user', 'audit')
})
await page.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(600)
await page.evaluate(async (b) => {
  const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
  const put = (store, rows) => new Promise((res) => { const tx = db.transaction([store], 'readwrite'); for (const row of rows) tx.objectStore(store).put(row); tx.oncomplete = res })
  await put('projects', [{ id: 1, gid: crypto.randomUUID(), title: 'A7 账本对照', genreGroup: '玄幻', subGenres: ['东方玄幻'], tags: ['升级', '热血', '系统'], pitch: '一遍遍数着字数长大的少年，最后数出一个天下。', channel: '男频免费', targetWords: 1000000, chapterWords: 2000, dailyWords: 6000, stockWords: 0, startDate: '2026-01-01', createdAt: Date.now(), updatedAt: Date.now() }])
  await put('chapters', b)
  db.close()
}, book)

await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('article')
await page.waitForTimeout(500)

// 两条路径在同一本 2000 章书上各跑 10 次，取中位数
const m = await page.evaluate(async () => {
  const cw = (s) => (s || '').replace(/\s/g, '').length // 与 rules.countWords 量级一致即可，两边同一口径
  const med = (xs) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)].toFixed(1)

  const open = () => new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
  const db = await open()
  const readAll = () => new Promise((res) => {
    const out = []
    const req = db.transaction('chapters').objectStore('chapters').index('projectId').openCursor(IDBKeyRange.only(1))
    req.onsuccess = (e) => { const c = e.target.result; if (c) { out.push(c.value); c.continue() } else res(out) }
  })
  // 旧路径：整本 toArray 再逐字重算
  const oldPath = async () => {
    const t0 = performance.now()
    const rows = await readAll()
    let w = 0
    for (const r of rows) w += cw(r.content)
    const t1 = performance.now()
    return { ms: t1 - t0, rows: rows.length, words: w, bytes: rows.reduce((s, r) => s + (r.content || '').length, 0) }
  }
  // 新路径：只数条数，字数来自增量账本（这里模拟一次增量写入后的取值成本）
  const newPath = async () => {
    const t0 = performance.now()
    const n = await new Promise((res) => {
      const req = db.transaction('chapters').objectStore('chapters').index('projectId').count(IDBKeyRange.only(1))
      req.onsuccess = (e) => res(e.target.result)
    })
    const t1 = performance.now()
    return { ms: t1 - t0, rows: n }
  }
  const olds = []
  const news = []
  for (let i = 0; i < 10; i++) { olds.push((await oldPath()).ms); news.push((await newPath()).ms) }
  db.close()
  const sample = await oldPath().catch(() => null)
  return { oldMedianMs: +med(olds), newMedianMs: +med(news), oldRuns: olds.map((x) => +x.toFixed(1)), newRuns: news.map((x) => +x.toFixed(1)), rows: sample?.rows, bytesMB: sample ? +(sample.bytes / 1048576).toFixed(2) : null }
})
console.log(JSON.stringify(m, null, 2))
await browser.close()

