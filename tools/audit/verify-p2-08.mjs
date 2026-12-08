import { launch, BASE, shot } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const { browser, page } = await launch()
const R = { errors: [] }
page.on('pageerror', (e) => R.errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') R.errors.push('console: ' + m.text().slice(0, 120)) })
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 40 })
await setCurrent(page, s.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('九阶段流水线'), null, { timeout: 60000 })
const overview = await page.evaluate(() => {
  const t = document.body.innerText.replace(/\s+/g, ' ')
  const m = t.match(/累计正文 ([\d,]+)/) || t.match(/累计正文([\d,]+)/)
  return { raw: m ? m[1] : '', text: t.slice(t.indexOf('累计正文'), t.indexOf('累计正文') + 30) }
})
await page.evaluate(() => { location.hash = '#/projects' })
await page.waitForTimeout(900)
const projects = await page.evaluate(() => {
  const t = document.body.innerText.replace(/\s+/g, ' ')
  const m = t.match(/([\d,]+) \/ [\d,]+ 字/)
  return { raw: m ? m[1] : '', text: m ? m[0] : '' }
})
R.overview = overview
R.projects = projects
R.equal = overview.raw === projects.raw && !!overview.raw
await shot(page, 'p208-projects')
console.log(JSON.stringify(R, null, 2))
await browser.close()
