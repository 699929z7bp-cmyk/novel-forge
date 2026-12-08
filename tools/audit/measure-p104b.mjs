import { launch, BASE } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const { browser, page } = await launch()
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s2 = await seed(page, { books: 10, chapters: 500 })
await setCurrent(page, s2.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('项目库'), null, { timeout: 90000 })
await page.waitForTimeout(1500)
await page.evaluate(() => { location.hash = '#/projects' })
const t = Date.now()
await page.waitForFunction(() => (document.querySelector('main')?.innerText || '').includes('字'), null, { timeout: 90000 })
const firstContentMs = Date.now() - t
await page.waitForTimeout(1200)
const info = await page.evaluate(() => ({
  nodes: document.getElementsByTagName('*').length,
  links: document.querySelectorAll('main a').length,
  heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
  text: (document.querySelector('main')?.innerText || '').slice(0, 160).replace(/\n/g, '|'),
}))
await page.screenshot({ path: 'tools/audit/shots/p104-projects.png' })
console.log(JSON.stringify({ firstContentMs, info }, null, 2))
await browser.close()
