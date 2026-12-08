import { launch, BASE } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const { browser, page } = await launch()
const errs = []
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message + '\n' + (e.stack || '').split('\n').slice(0, 4).join('\n')))
page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()) })
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 300 })
await setCurrent(page, s.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('h1')
await page.evaluate(() => { location.hash = '#/chapters' })
await page.waitForTimeout(2500)
const info = await page.evaluate(() => ({
  tables: document.querySelectorAll('table').length,
  mainText: (document.querySelector('main')?.innerText || '').slice(0, 400).replace(/\n/g, ' | '),
  bodyLen: document.body.innerHTML.length,
  wide: window.matchMedia('(min-width: 768px)').matches,
  nodes: document.getElementsByTagName('*').length,
}))
console.log(JSON.stringify({ info, errs }, null, 2))
await browser.close()
