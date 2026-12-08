import { launch, BASE, shot } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const { browser, page } = await launch()
const R = { errors: [] }
page.on('pageerror', (e) => R.errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') R.errors.push('console: ' + m.text().slice(0, 120)) })
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 5 })
await setCurrent(page, s.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.evaluate(() => { location.hash = '#/verify' })
await page.waitForTimeout(1200)
// 记一条全 0 的观测
await page.getByRole('button', { name: '+ 记一次' }).click()
await page.waitForTimeout(900)
const badge = () => page.evaluate(() => {
  const t = document.body.innerText
  const i = t.indexOf('当前信号')
  return i >= 0 ? t.slice(i, i + 40).replace(/\s+/g, ' ') : ''
})
R.zeroRecord = await badge()
// 填 1 本同类
const num = page.locator('input[type="number"]').first()
await num.fill('1')
await num.blur()
await page.waitForTimeout(900)
R.oneRecord = await badge()
await shot(page, 'p301-verify')
console.log(JSON.stringify(R, null, 2))
await browser.close()
