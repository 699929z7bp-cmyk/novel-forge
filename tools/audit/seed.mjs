import { launch, BASE } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? Number(process.argv[i + 1]) : d }
const books = arg('books', 1)
const chapters = arg('chapters', 2000)

const { browser, page } = await launch()
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const r = await seed(page, { books, chapters })
await setCurrent(page, r.projectIds[0])
const est = await page.evaluate(async () => {
  const e = await navigator.storage.estimate()
  return { quotaMB: Math.round(e.quota / 1048576), idbMB: +((e.usageDetails?.indexedDB ?? 0) / 1048576).toFixed(2) }
})
console.log(JSON.stringify({ books, chapters, ...r, est }, null, 2))
await browser.close()
