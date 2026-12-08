import { launch, BASE, shot } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const { browser, page } = await launch()
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 2000 })
await setCurrent(page, s.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('h1')

const pid = s.projectIds[0]
const raw = await page.evaluate((pid) => new Promise((res) => {
  const req = indexedDB.open('novel-forge')
  req.onsuccess = () => {
    const db = req.result
    const tx = db.transaction('chapters', 'readonly')
    const store = tx.objectStore('chapters')
    const idx = store.index('projectId')
    const t0 = performance.now()
    const gr = idx.getAll(pid)
    gr.onsuccess = () => {
      const readMs = isNaN(t0) ? 0 : performance.now() - t0
      const rows = gr.result
      const t1 = performance.now()
      let chars = 0
      for (const r of rows) chars += (r.content || '').length
      const scanMs = performance.now() - t1
      const t2 = performance.now()
      const kr = store.getAllKeys()
      kr.onsuccess = () => res({ rows: rows.length, contentChars: chars, readMs: +readMs.toFixed(1), scanMs: +scanMs.toFixed(1), keysMs: +(performance.now() - t2).toFixed(1), keys: kr.result.length, bytes: JSON.stringify(rows).length })
    }
  }
}), pid)

const t0 = Date.now()
await page.evaluate(() => { location.hash = '#/manuscript?index=1' })
await page.waitForFunction(() => {
  const t = document.querySelector('#manuscript-body')
  return !!t && (t.textContent || '').length > 10
}, null, { timeout: 60000 })
const openMs = Date.now() - t0
await page.waitForTimeout(1200)
const dom = await page.evaluate(() => ({
  nodes: document.getElementsByTagName('*').length,
  listRows: document.querySelectorAll('[data-listch]').length,
  buttons: document.querySelectorAll('button').length,
  inputs: document.querySelectorAll('input,textarea').length,
}))
await shot(page, 'p102-before')
console.log(JSON.stringify({ raw, openMs, dom }, null, 2))
await browser.close()

