import { launch, BASE } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const { browser, page } = await launch()
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s2 = await seed(page, { books: 10, chapters: 500 })
await setCurrent(page, s2.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => !!document.querySelector('main'), null, { timeout: 60000 })
await page.evaluate(() => { location.hash = '#/projects' })
const t2 = Date.now()
await page.waitForFunction(() => document.querySelectorAll('main a').length >= 5, null, { timeout: 60000 })
const firstContentMs = Date.now() - t2
await page.waitForTimeout(1500)
const settle = await page.evaluate(() => ({
  nodes: document.getElementsByTagName('*').length,
  links: document.querySelectorAll('main a').length,
  heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
  text: (document.querySelector('main')?.innerText || '').slice(0, 200).replace(/\n/g, '|'),
}))
console.log(JSON.stringify({ firstContentMs, settle }, null, 2))
await browser.close()
