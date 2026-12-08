import { launch, BASE } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const N = Number(process.argv[2] || 2000)
const { browser, page } = await launch()
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: N })
await setCurrent(page, s.projectIds[0])
await page.goto(BASE + '#/overview', { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(600)
const runs = []
for (let i = 0; i < 3; i++) {
  const t0 = Date.now()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.body.innerText.includes('累计正文'), null, { timeout: 180000 })
  const card = Date.now() - t0
  await page.waitForFunction(() => document.body.innerText.includes('九阶段流水线'), null, { timeout: 180000 })
  const all = Date.now() - t0
  const txt = await page.evaluate(() => document.body.innerText)
  runs.push({ card, all, issues: (txt.match(/(\d+)\s*条一致性待确认/) || [])[0] || (txt.includes('干净') ? '干净' : txt.includes('校验中') ? '校验中' : '—') })
  await page.waitForTimeout(400)
}
console.log(JSON.stringify({ chapters: N, runs }, null, 2))
await browser.close()
