import { launch, BASE } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const { browser, page } = await launch()
page.on('pageerror', (e) => console.log('ERR', e.message))
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 40 })
await setCurrent(page, s.projectIds[0])
for (const r of ['overview', 'chapters', 'manuscript', 'ai']) {
  await page.goto(BASE + '#/' + r, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(1500)
  console.log('=== ' + r + ' :: ' + page.url())
  console.log((await page.evaluate(() => document.body.innerText)).replace(/\n+/g, ' | ').slice(0, 220))
}
await browser.close()
