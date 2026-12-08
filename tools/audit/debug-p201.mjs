import { launch, BASE } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const { browser, page } = await launch()
page.on('console', (m) => { if (m.text().includes('[p201]')) console.log('LOG', m.text()) })
page.on('pageerror', (e) => console.log('ERR', e.message))
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 600 })
await setCurrent(page, s.projectIds[0])
await page.goto(BASE + '#/overview', { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForTimeout(4000)
console.log('state', await page.evaluate(() => (document.body.innerText.includes('校验中') ? '校验中' : 'settled')))
await browser.close()
