import { launch, BASE } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const out = {}
const { browser, page } = await launch()
const errs = []
page.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message))

await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s1 = await seed(page, { books: 1, chapters: 2000 })
await setCurrent(page, s1.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('h1')
await page.evaluate(() => { location.hash = '#/manuscript?index=1' })
await page.waitForFunction(() => { const t = document.querySelector('#manuscript-body'); return !!t && (t.textContent || '').length > 10 }, null, { timeout: 60000 })
await page.waitForTimeout(800)

const hasItems = () => document.querySelectorAll('[data-idx]').length > 0
const t0 = Date.now()
await page.keyboard.press('Control+k')
await page.waitForFunction(hasItems, null, { timeout: 20000 })
out.palette2000 = { firstResultMs: Date.now() - t0 }
await page.waitForTimeout(300)
out.palette2000.items = await page.evaluate(() => document.querySelectorAll('[data-idx]').length)
out.palette2000.first = (await page.evaluate(() => document.querySelector('[data-idx]')?.innerText || '')).replace(/\n/g, ' ')

const t1 = Date.now()
await page.keyboard.type('旧账', { delay: 30 })
await page.waitForFunction(() => {
  const o = document.querySelector('[data-idx]')
  return !!o && o.innerText.includes('旧账')
}, null, { timeout: 10000 })
out.palette2000.filterMs = Date.now() - t1
out.palette2000.afterType = (await page.evaluate(() => document.querySelector('[data-idx]')?.innerText || '')).replace(/\n/g, ' ')
await page.keyboard.press('Escape')
await page.waitForTimeout(300)

const s2 = await seed(page, { books: 10, chapters: 500 })
await setCurrent(page, s2.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('h1')
const t2 = Date.now()
await page.evaluate(() => { location.hash = '#/projects' })
await page.waitForFunction(() => document.querySelectorAll('main a').length >= 5, null, { timeout: 60000 })
out.projects10x500 = { firstContentMs: Date.now() - t2 }
await page.waitForTimeout(1500)
out.projects10x500.settle = await page.evaluate(() => ({
  nodes: document.getElementsByTagName('*').length,
  links: document.querySelectorAll('main a').length,
  heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
}))
out.errors = errs
console.log(JSON.stringify(out, null, 2))
await browser.close()
