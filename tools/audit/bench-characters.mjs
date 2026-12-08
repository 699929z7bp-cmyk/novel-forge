import { launch, BASE, shot } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const CH = Number(process.argv[2] || 100)
const RE = Number(process.argv[3] || 300)
const { browser, page } = await launch()
const R = { chars: CH, rels: RE, errors: [] }
page.on('pageerror', (e) => R.errors.push('pageerror: ' + e.message))
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 30, chars: CH, rels: RE })
await setCurrent(page, s.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
const t0 = Date.now()
await page.evaluate(() => { location.hash = '#/characters' })
await page.waitForFunction(() => !document.body.innerText.includes('载入'), null, { timeout: 120000 }).catch(() => {})
await page.waitForTimeout(1200)
R.readyMs = Date.now() - t0
R.dom = await page.evaluate(() => ({
  nodes: document.querySelectorAll('*').length,
  inputs: document.querySelectorAll('input,textarea,select').length,
  svg: document.querySelectorAll('svg *').length,
  text: document.body.innerText.replace(/\s+/g, '').length,
}))
await shot(page, 'p303-characters-' + CH)
console.log(JSON.stringify(R, null, 2))
await browser.close()
