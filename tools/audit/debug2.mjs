import { launch, BASE } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const { browser, page } = await launch()
const errs = []
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()) })
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 60 })
await setCurrent(page, s.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('h1')
await page.evaluate(() => { location.hash = '#/chapters' })
await page.waitForFunction(() => (document.querySelector('main')?.innerText || '').includes('节奏带'), null, { timeout: 60000 })
await page.waitForTimeout(800)
const btns = await page.evaluate(() => [...document.querySelectorAll('button')].map((b) => ({ t: (b.innerText || '').trim().slice(0, 14), tag: b.tagName, r: b.getAttribute('role') })).filter((x) => x.t))
console.log('buttons:', JSON.stringify(btns.slice(0, 25)))
// press enter in first title
await page.locator('table tbody tr[data-ch="1"] td:nth-child(2) input').click()
await page.keyboard.press('Enter')
await page.waitForTimeout(600)
const after = await page.evaluate(() => ({
  table: !!document.querySelector('table'),
  focused: document.activeElement?.tagName,
  row: document.activeElement?.closest?.('tr[data-ch]')?.getAttribute('data-ch'),
  mainLen: (document.querySelector('main')?.innerText || '').length,
}))
console.log('afterEnter:', JSON.stringify(after))
console.log('errs:', JSON.stringify(errs))
await browser.close()
