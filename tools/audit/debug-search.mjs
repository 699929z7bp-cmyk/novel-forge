import { launch, BASE } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const { browser, page } = await launch()
const logs = []
page.on('pageerror', (e) => logs.push('PAGEERROR ' + e.message))
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 200 })
await setCurrent(page, s.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('h1')
await page.evaluate(() => { location.hash = '#/manuscript?index=1' })
await page.waitForFunction(() => { const t = document.querySelector('#manuscript-body'); return !!t && (t.textContent || '').length > 10 }, null, { timeout: 60000 })
await page.waitForTimeout(600)
const state = () => page.evaluate(() => ({
  pressed: [...document.querySelectorAll('button[aria-pressed]')].map((b) => b.innerText.replace(/\n/g, ' ')).slice(0, 6),
  q: document.querySelector('input[placeholder="搜章号 / 标题"]')?.value,
  rows: document.querySelectorAll('[role="listbox"] button[role="option"]').length,
  first: document.querySelector('[role="listbox"] button[role="option"]')?.innerText.replace(/\n/g, ' '),
}))
logs.push('initial ' + JSON.stringify(await state()))
await page.locator('button:has-text("未写")').first().click()
await page.waitForTimeout(500)
logs.push('afterEmpty ' + JSON.stringify(await state()))
await page.locator('button:has-text("全部")').first().click()
await page.waitForTimeout(500)
logs.push('afterAll ' + JSON.stringify(await state()))
await page.locator('input[placeholder="搜章号 / 标题"]').fill('150')
await page.waitForTimeout(800)
logs.push('afterSearch150 ' + JSON.stringify(await state()))
console.log(logs.join('\n'))
await browser.close()
