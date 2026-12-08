import { launch, BASE, shot } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const { browser, page } = await launch()
const R = { errors: [] }
page.on('pageerror', (e) => R.errors.push('pageerror: ' + e.message))
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 3 })
await setCurrent(page, s.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.evaluate(() => { location.hash = '#/manuscript?index=1' })
await page.waitForTimeout(1200)
const ta = page.locator('textarea').first()
const before = await ta.inputValue()
await ta.click()
await page.keyboard.press('Control+End')
for (let i = 1; i <= 60; i++) {
  await page.keyboard.type('追加' + i + '｜')
  if (i % 10 === 0) await page.waitForTimeout(60)
}
const afterType = await ta.inputValue()
for (let i = 0; i < 60; i++) {
  await page.keyboard.press('Control+z')
  if (i % 10 === 9) await page.waitForTimeout(60)
}
await page.waitForTimeout(400)
const afterUndo = await ta.inputValue()
R.beforeLen = before.length
R.afterTypeLen = afterType.length
R.afterUndoLen = afterUndo.length
R.backToStart = afterUndo === before
R.leftChars = afterUndo.length - before.length
// 跨章隔离：切到第 2 章再按 Ctrl+Z，第 1 章不该被改回
await page.evaluate(() => { location.hash = '#/manuscript?index=2' })
await page.waitForTimeout(800)
await page.keyboard.press('Control+z')
await page.waitForTimeout(300)
await page.evaluate(() => { location.hash = '#/manuscript?index=1' })
await page.waitForTimeout(800)
R.chapter1AfterCrossUndo = (await page.locator('textarea').first().inputValue()) === afterUndo
await shot(page, 'p302-undo')
console.log(JSON.stringify(R, null, 2))
await browser.close()
