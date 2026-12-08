import { launch, BASE } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const { browser, page } = await launch()
const errs = []
page.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') errs.push('console ' + m.text().slice(0, 300)) })
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s2 = await seed(page, { books: 10, chapters: 500 })
await setCurrent(page, s2.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForTimeout(6000)
const st = await page.evaluate(() => ({
  hash: location.hash,
  bodyLen: document.body.innerText.length,
  head: document.body.innerText.slice(0, 200).replace(/\n/g, '|'),
  main: !!document.querySelector('main'),
  rootKids: document.getElementById('root')?.children.length,
}))
console.log(JSON.stringify({ st, errs }, null, 2))
await page.screenshot({ path: 'tools/audit/shots/p104-debug.png', fullPage: false })
await browser.close()
