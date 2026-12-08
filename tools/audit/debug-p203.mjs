import { launch, BASE } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const { browser, page } = await launch()
page.on('pageerror', (e) => console.log('ERR', e.message))
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 200)) })
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 3 })
await setCurrent(page, s.projectIds[0])
await page.evaluate(() => {
  const k = 'novel-forge-app'
  const j = JSON.parse(localStorage.getItem(k))
  j.state.ai = { ...j.state.ai, apiKey: 'sk-legacy-P203-zzz' }
  localStorage.setItem(k, JSON.stringify(j))
})
await page.goto(BASE + '#/ai', { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForTimeout(3000)
console.log('url', page.url())
console.log('body', (await page.evaluate(() => document.body.innerText)).slice(0, 300))
console.log('migrated', await page.evaluate(() => ({
  ss: sessionStorage.getItem('nf:ai-key'),
  ls: (localStorage.getItem('novel-forge-app') || '').includes('sk-legacy'),
})))
await browser.close()
