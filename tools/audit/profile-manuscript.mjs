import { launch, BASE } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const { browser, page } = await launch()
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 2000 })
await setCurrent(page, s.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('h1')
await page.waitForTimeout(800)

const cdp = await page.context().newCDPSession(page)
await cdp.send('Profiler.enable')
await cdp.send('Profiler.setSamplingInterval', { interval: 200 })
await cdp.send('Profiler.start')

const t0 = Date.now()
await page.evaluate(() => { location.hash = '#/manuscript?index=1' })
await page.waitForFunction(() => {
  const t = document.querySelector('#manuscript-body')
  return !!t && (t.textContent || '').length > 10
}, null, { timeout: 60000 })
const openMs = Date.now() - t0
await page.waitForTimeout(600)
const { profile } = await cdp.send('Profiler.stop')

const byId = new Map(profile.nodes.map((n) => [n.id, n]))
const self = new Map()
const dt = profile.timeDeltas
for (let i = 0; i < profile.samples.length; i++) {
  const id = profile.samples[i]
  const n = byId.get(id)
  if (!n) continue
  const f = n.callFrame
  const key = `${f.functionName || '(anonymous)'} @ ${(f.url || '').split('/').pop()}:${f.lineNumber}`
  self.set(key, (self.get(key) || 0) + (dt[i] || 0))
}
const top = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 18).map(([k, v]) => `${(v / 1000).toFixed(1)}ms  ${k}`)
const total = [...self.values()].reduce((a, b) => a + b, 0) / 1000
const kinds = {}
for (const n of profile.nodes) { const f = n.callFrame; const u = (f.url || 'native'); const k = u.includes('assets/') ? u.split('/').pop().split('-')[0] : u; kinds[k] = (kinds[k] || 0) + 0 }
console.log(JSON.stringify({ openMs, profiledMs: +total.toFixed(0), samples: profile.samples.length }, null, 2))
console.log(top.join('\n'))
await browser.close()
