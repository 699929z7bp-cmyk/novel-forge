import { launch, BASE, shot } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const { browser, page } = await launch()
const R = { errors: [] }
page.on('pageerror', (e) => R.errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') R.errors.push('console: ' + m.text().slice(0, 140)) })
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 600 })
await setCurrent(page, s.projectIds[0])
await page.goto(BASE + '#/overview', { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('九阶段流水线'), null, { timeout: 120000 })
const early = await page.evaluate(() => {
  const t = document.body.innerText
  return { checkState: t.includes('校验中') ? '校验中' : t.includes('干净') ? '干净' : '—' }
})
await page.waitForTimeout(1500)
const late = await page.evaluate(() => {
  const t = document.body.innerText
  return { checkState: t.includes('校验中') ? '校验中' : t.includes('干净') ? '干净' : (t.match(/(\d+)\s*条一致性待确认/) || ['—'])[0] }
})
R.early = early
R.late = late
await shot(page, 'p201-overview')
console.log(JSON.stringify(R, null, 2))
await browser.close()
