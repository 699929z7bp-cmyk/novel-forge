import { launch, BASE } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const { browser, page } = await launch()
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 200 })
await setCurrent(page, s.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('h1')
await page.evaluate(() => { location.hash = '#/manuscript?index=1' })
await page.waitForFunction(() => { const t = document.querySelector('#manuscript-body'); return !!t && (t.textContent || '').length > 10 }, null, { timeout: 60000 })
await page.waitForTimeout(900)
const info = await page.evaluate(() => {
  const list = document.querySelector('[role="listbox"]')
  const btns = [...list.querySelectorAll('button[role="option"]')]
  const hs = {}
  for (const b of btns) { const k = Math.round(b.getBoundingClientRect().height * 10) / 10; hs[k] = (hs[k] || 0) + 1 }
  const heads = [...list.querySelectorAll('div.flex.items-baseline')].slice(0, 3).map((d) => Math.round(d.getBoundingClientRect().height * 10) / 10)
  return {
    rows: btns.length, heights: hs, heads,
    listNodes: list.getElementsByTagName('*').length,
    listH: list.clientHeight, listScrollH: list.scrollHeight,
    listPadding: getComputedStyle(list).paddingTop,
    gap: btns[1] ? Math.round((btns[1].getBoundingClientRect().top - btns[0].getBoundingClientRect().bottom) * 10) / 10 : null,
  }
})
console.log(JSON.stringify(info, null, 2))
await browser.close()
