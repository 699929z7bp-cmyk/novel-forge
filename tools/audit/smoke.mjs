import { launch, BASE, shot, waitShell } from './lib.mjs'

const { browser, page } = await launch()
const errors = []
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()) })

const t0 = Date.now()
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await waitShell(page)
const shellMs = Date.now() - t0
await page.waitForTimeout(1500)

const info = await page.evaluate(async () => {
  const dbs = await indexedDB.databases()
  const est = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null
  return { href: location.href, text: document.body.innerText.slice(0, 300), dbs, est, localKeys: Object.keys(localStorage) }
})
console.log(JSON.stringify({ shellMs, ...info, errors }, null, 2))
await shot(page, '00-empty-first-run')
await browser.close()
