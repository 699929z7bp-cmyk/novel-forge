import { launch, BASE, shot } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const { browser, page } = await launch()
const R = { errors: [] }
page.on('pageerror', (e) => R.errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') R.errors.push('console: ' + m.text().slice(0, 120)) })
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 2000 })
await setCurrent(page, s.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.evaluate(() => { location.hash = '#/chapters' })
await page.waitForFunction(() => document.body.innerText.includes('节奏带'), null, { timeout: 90000 })
await page.waitForTimeout(600)
const read = () => page.evaluate(() => {
  const t = document.body.innerText.replace(/\s+/g, ' ')
  const m = t.match(/第 (\d+)–(\d+) 章 \/ 共 (\d+) 章/)
  const bars = document.querySelectorAll('section div.flex.h-7 button').length
  return { range: m ? m[0] : '', from: m ? +m[1] : 0, to: m ? +m[2] : 0, total: m ? +m[3] : 0, bars }
})
R.page1 = await read()
await shot(page, 'p209-strip-1')
for (let i = 0; i < 3; i++) { await page.getByRole('button', { name: '往后一段' }).click(); await page.waitForTimeout(250) }
R.page4 = await read()
for (let i = 0; i < 2; i++) { await page.getByRole('button', { name: '往后一段' }).click(); await page.waitForTimeout(250) }
R.lastPage = await read()
await shot(page, 'p209-strip-last')
R.lastNextDisabled = await page.getByRole('button', { name: '往后一段' }).isDisabled()
// 点最后一格的章号：应跳到最后一章
const lastBar = page.locator('section div.flex.h-7 button').last()
const title = await lastBar.getAttribute('title')
await lastBar.click()
await page.waitForTimeout(500)
R.clickedLast = title
console.log(JSON.stringify(R, null, 2))
await browser.close()
