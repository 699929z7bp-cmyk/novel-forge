import { launch, BASE, shot } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const { browser, page } = await launch()
const R = { errors: [] }
page.on('pageerror', (e) => R.errors.push('pageerror: ' + e.message))
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 2000 })
await setCurrent(page, s.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.evaluate(() => { location.hash = '#/chapters' })
await page.waitForFunction(() => document.body.innerText.includes('节奏带'), null, { timeout: 90000 })
await page.waitForTimeout(500)
const read = () => page.evaluate(() => {
  const t = document.body.innerText.replace(/\s+/g, ' ')
  const m = t.match(/第 (\d+)–(\d+) 章 \/ 共 (\d+) 章/)
  return { range: m ? m[0] : '', bars: document.querySelectorAll('section div.flex.h-7 button').length }
})
let guard = 0
while (!(await page.getByRole('button', { name: '往后一段' }).isDisabled()) && guard < 20) {
  await page.getByRole('button', { name: '往后一段' }).click()
  await page.waitForTimeout(180)
  guard++
}
R.clicksToLast = guard
R.lastPage = await read()
await shot(page, 'p209-strip-last')
// 回到第一段，再用报警/表格以外的方式：点该段最后一格后再看范围是否跟着翻
const bars = page.locator('section div.flex.h-7 button')
R.lastBarTitle = await bars.last().getAttribute('title')
await bars.last().click()
await page.waitForTimeout(400)
R.afterClickLast = await read()
console.log(JSON.stringify(R, null, 2))
await browser.close()
