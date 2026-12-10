import { chromium } from 'playwright'

const EXE = 'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe'
const BASE = 'http://localhost:4173'

const browser = await chromium.launch({ headless: true, executablePath: EXE })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await ctx.newPage()
const reqs = []
page.on('response', async (r) => {
  const u = r.url()
  if (!u.startsWith(BASE)) return
  try {
    const h = r.headers()
    const len = Number(h['content-length'] || 0)
    reqs.push({ url: u.replace(BASE, ''), type: (h['content-type'] || '').split(';')[0], bytes: len, enc: h['content-encoding'] || 'none' })
  } catch { /* 忽略取不到头的响应 */ }
})
const t0 = Date.now()
await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('article, h1, form', { timeout: 15000 })
await page.waitForTimeout(1200)
const until = Date.now() - t0
// 真实传输量用 resource timing 的 transferSize 更准
const sizes = await page.evaluate(() =>
  performance.getEntriesByType('resource').map((e) => ({ name: e.name, transfer: e.transferSize, decoded: e.decodedBodySize, type: e.initiatorType })),
)
const js = sizes.filter((s) => /\.js(\?|$)/.test(s.name))
const css = sizes.filter((s) => /\.css(\?|$)/.test(s.name))
const sum = (arr, k) => arr.reduce((a, b) => a + (b[k] || 0), 0)
console.log(JSON.stringify({
  untilFirstScreenMs: until,
  requests: sizes.length,
  jsCount: js.length,
  jsTransferKB: +(sum(js, 'transfer') / 1024).toFixed(1),
  jsDecodedKB: +(sum(js, 'decoded') / 1024).toFixed(1),
  cssCount: css.length,
  cssTransferKB: +(sum(css, 'transfer') / 1024).toFixed(1),
  allTransferKB: +(sum(sizes, 'transfer') / 1024).toFixed(1),
  biggest: sizes.sort((a, b) => b.transfer - a.transfer).slice(0, 5).map((s) => ({ f: s.name.replace(BASE, ''), kb: +(s.transfer / 1024).toFixed(1) })),
}, null, 2))
await browser.close()
