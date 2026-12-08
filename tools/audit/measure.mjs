import { launch, BASE, shot } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const { browser, page } = await launch()
page.on('pageerror', (e) => console.log('PAGEERROR', e.message))
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 300 })
await setCurrent(page, s.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('h1', { timeout: 30000 })
await page.evaluate(() => { location.hash = '#/chapters' })
await page.waitForFunction(() => (document.querySelector('main')?.innerText || '').includes('节奏带'), null, { timeout: 60000 })
await page.waitForTimeout(1200)
const m = await page.evaluate(() => {
  const table = document.querySelector('table')
  if (!table) return { error: 'no table', text: (document.querySelector('main')?.innerText || '').slice(0, 300) }
  const trs = table.querySelectorAll('tbody tr')
  const heights = {}
  const headerH = []
  for (const tr of trs) {
    const h = Math.round(tr.getBoundingClientRect().height * 10) / 10
    if (tr.querySelector('td[colspan]')) headerH.push(h)
    else heights[h] = (heights[h] || 0) + 1
  }
  const mobile = document.querySelector('main .md\\:hidden')
  const scroller = table.closest('div.overflow-auto')
  return {
    totalNodes: document.getElementsByTagName('*').length,
    tableNodes: table.getElementsByTagName('*').length,
    mobileNodes: mobile ? mobile.getElementsByTagName('*').length : 0,
    rows: trs.length,
    chapterRowHeights: heights,
    headerRowHeights: headerH,
    scrollerClientH: scroller ? scroller.clientHeight : null,
    scrollerScrollH: scroller ? scroller.scrollHeight : null,
    mobileDisplay: mobile ? getComputedStyle(mobile).display : null,
  }
})
console.log(JSON.stringify(m, null, 2))
await shot(page, 'measure-300')
await browser.close()
