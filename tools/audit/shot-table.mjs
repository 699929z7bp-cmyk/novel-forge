import { launch, BASE, shot } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const { browser, page } = await launch()
await page.setViewportSize({ width: 1440, height: 900 })
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 300 })
await setCurrent(page, s.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('h1')
await page.evaluate(() => { location.hash = '#/chapters' })
await page.waitForFunction(() => (document.querySelector('main')?.innerText || '').includes('节奏带'), null, { timeout: 60000 })
await page.waitForTimeout(800)
// 把表格滚进视口
await page.evaluate(() => {
  const t = document.querySelector('table')
  t.scrollIntoView({ block: 'start' })
  window.scrollBy(0, -80)
})
await page.waitForTimeout(600)
await shot(page, 'p101-table-top')
// 行高一致性
const h = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('table tbody tr[data-ch]')]
  const hs = {}
  for (const r of rows) { const k = Math.round(r.getBoundingClientRect().height); hs[k] = (hs[k] || 0) + 1 }
  const chips = [...document.querySelectorAll('table tbody tr[data-ch] td:nth-child(8)')].slice(0, 8).map((td) => td.innerText.replace(/\n/g, ' '))
  return { heights: hs, chips }
})
console.log(JSON.stringify(h))
// 滚到中部截图
await page.evaluate(() => { const sc = document.querySelector('table').closest('div.overflow-auto'); sc.scrollTop = Math.round(sc.scrollHeight * 0.45) })
await page.waitForTimeout(700)
await page.evaluate(() => { const t = document.querySelector('table'); const r = t.getBoundingClientRect(); if (r.top < 0) window.scrollBy(0, r.top - 70) })
await page.waitForTimeout(400)
await shot(page, 'p101-table-mid')
// 2000 章同页视觉
await page.evaluate(async () => {
  const req = indexedDB.open('novel-forge')
  await new Promise((res) => { req.onsuccess = res; req.onerror = res })
})
await browser.close()
