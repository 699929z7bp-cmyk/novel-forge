import { launch, BASE, shot } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const { browser, page } = await launch()
const logs = []
page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + ' @ ' + (e.stack || '').split('\n')[1]))
page.on('console', (m) => logs.push(m.type() + ': ' + m.text().slice(0, 300)))
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 300 })
await setCurrent(page, s.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('h1')
await page.evaluate(() => { location.hash = '#/chapters' })
await page.waitForFunction(() => (document.querySelector('main')?.innerText || '').includes('节奏带'), null, { timeout: 60000 })
await page.waitForTimeout(800)
logs.push('before click: table=' + (await page.evaluate(() => !!document.querySelector('table'))))
const btn = page.locator('main button:has-text("去第")').nth(5)
logs.push('btn text=' + (await btn.innerText()).trim())
await btn.click()
await page.waitForTimeout(400)
logs.push('after click: ' + JSON.stringify(await page.evaluate(() => ({
  table: !!document.querySelector('table'),
  bodyLen: document.body.innerText.length,
  head: document.body.innerText.slice(0, 120).replace(/\n/g, '|'),
  rootKids: document.getElementById('root')?.children.length,
}))))
await page.waitForTimeout(1500)
logs.push('later: ' + JSON.stringify(await page.evaluate(() => ({
  table: !!document.querySelector('table'),
  bodyLen: document.body.innerText.length,
  head: document.body.innerText.slice(0, 120).replace(/\n/g, '|'),
}))))
await shot(page, 'p101-jump-crash')
console.log(logs.join('\n'))
await browser.close()
