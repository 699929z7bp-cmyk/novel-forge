import { launch, BASE, shot } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const { browser, page } = await launch()
const logs = []
page.on('pageerror', (e) => logs.push('PAGEERROR ' + e.message))
page.on('console', (m) => logs.push(m.type() + ': ' + m.text().slice(0, 200)))
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 30 })
await setCurrent(page, s.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('h1')
await page.evaluate(() => { location.hash = '#/chapters' })
await page.waitForFunction(() => (document.querySelector('main')?.innerText || '').includes('节奏带'), null, { timeout: 60000 })
await page.waitForTimeout(800)
const count0 = await page.evaluate(() => document.querySelectorAll('table tbody tr[data-ch]').length)
await page.locator('button:has-text("新增章节")').first().click()
for (const t of [500, 1500, 3000]) {
  await page.waitForTimeout(t === 500 ? 500 : t - 500)
  const st = await page.evaluate(() => ({
    rows: [...document.querySelectorAll('table tbody tr[data-ch]')].map((r) => r.getAttribute('data-ch')).join(','),
    stat: (document.querySelector('main')?.innerText || '').match(/章节数[\s\S]{0,12}/)?.[0]?.replace(/\n/g, ' '),
    focus: document.activeElement?.tagName + '/' + (document.activeElement?.closest?.('tr[data-ch]')?.getAttribute('data-ch') ?? '-'),
  }))
  logs.push(t + 'ms ' + JSON.stringify(st))
}
await shot(page, 'p101-add-debug')
console.log('rows before=' + count0)
console.log(logs.join('\n'))
await browser.close()
