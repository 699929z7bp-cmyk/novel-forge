import { launch, BASE } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const { browser, page } = await launch()
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 10 })
await setCurrent(page, s.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('h1')
await page.evaluate(() => { location.hash = '#/manuscript?index=2' })
await page.waitForSelector('textarea')
await page.waitForTimeout(600)
const base = await page.evaluate(() => document.querySelector('textarea').value)
await page.locator('textarea').click()
await page.keyboard.press('Control+End')
for (let i = 0; i < 60; i++) await page.keyboard.insertText('第' + i + '句。')
const typed = await page.evaluate(() => document.querySelector('textarea').value)
let undos = 0, after = typed
for (let i = 0; i < 60; i++) {
  await page.keyboard.press('Control+z'); undos++
  after = await page.evaluate(() => document.querySelector('textarea').value)
  if (after === base) break
}
console.log(JSON.stringify({ baseLen: base.length, typedLen: typed.length, afterLen: after.length, undosUsed: undos, restored: after === base }, null, 2))
await browser.close()
