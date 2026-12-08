import { launch, BASE } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const N = Number(process.argv[2] || 2000)
const { browser, page } = await launch()
await page.addInitScript(() => {
  window.__lt = []
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) window.__lt.push({ start: Math.round(e.startTime), dur: Math.round(e.duration) })
    }).observe({ entryTypes: ['longtask'] })
  } catch {}
})
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: N })
await setCurrent(page, s.projectIds[0])
await page.goto(BASE + '#/overview', { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(800)
const runs = []
for (let i = 0; i < 3; i++) {
  const t0 = Date.now()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.body.innerText.includes('累计正文'), null, { timeout: 180000 })
  const card = Date.now() - t0
  await page.waitForTimeout(1200)
  const r = await page.evaluate((card) => {
    const lt = (window.__lt || []).filter((x) => x.start < card)
    return {
      before: lt.length,
      blocking: lt.reduce((s, x) => s + x.dur, 0),
      longest: lt.length ? Math.max(...lt.map((x) => x.dur)) : 0,
      after: (window.__lt || []).filter((x) => x.start >= card).map((x) => x.dur),
    }
  }, card)
  runs.push({ card, ...r })
  await page.waitForTimeout(400)
}
console.log(JSON.stringify({ chapters: N, runs }, null, 2))
await browser.close()
