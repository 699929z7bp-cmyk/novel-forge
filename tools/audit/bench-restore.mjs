import { launch, BASE } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const FIX = 'C:/Users/Administrator/AppData/Local/Temp/nf-shots/restore2000.json'
const { browser, page } = await launch()
await page.addInitScript(() => {
  window.__lt = []
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push({ start: Math.round(e.startTime), dur: Math.round(e.duration) }) }).observe({ entryTypes: ['longtask'] })
  } catch {}
})
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 3 })
await setCurrent(page, s.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
await page.setInputFiles('input[type="file"]', FIX)
await page.waitForFunction(() => document.body.innerText.includes('导入会覆盖当前库'), null, { timeout: 30000 })
const t0 = Date.now()
await page.getByRole('button', { name: /先备份再导入/ }).click()
const polls = []
const steps = new Set()
let done = 0
while (Date.now() - t0 < 60000) {
  const t = Date.now()
  let snap
  try {
    snap = await page.evaluate(() => ({
      open: document.body.innerText.includes('导入会覆盖当前库'),
      btns: [...document.querySelectorAll('button')].map((b) => b.textContent.trim()).filter((x) => /正在|导入中/.test(x)),
    }))
  } catch { snap = { open: true, btns: ['ERR'] } }
  polls.push(Date.now() - t)
  for (const b of snap.btns) steps.add(b)
  if (!snap.open) { done = Date.now() - t0; break }
  await page.waitForTimeout(20)
}
const lt = await page.evaluate(() => window.__lt || [])
console.log(JSON.stringify({
  totalMs: done,
  polls: polls.length,
  maxPollRtt: Math.max(...polls),
  steps: [...steps],
  stepCount: steps.size,
  longtasks: lt.length,
  maxLongtask: lt.length ? Math.max(...lt.map((x) => x.dur)) : 0,
}, null, 2))
await browser.close()
