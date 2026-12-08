import { launch, BASE, shot } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const { browser, page } = await launch()
const R = { errors: [] }
page.on('pageerror', (e) => R.errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') R.errors.push('console: ' + m.text().slice(0, 140)) })
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 3 })
await setCurrent(page, s.projectIds[0])
// 模拟老版本残留：明文 key 已在 localStorage
await page.evaluate(() => {
  const k = 'novel-forge-app'
  const j = JSON.parse(localStorage.getItem(k))
  j.state.ai = { ...j.state.ai, apiKey: 'sk-legacy-P203-zzz' }
  localStorage.setItem(k, JSON.stringify(j))
})
await page.goto(BASE + '#/ai', { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('API Key'))
await page.waitForTimeout(600)
R.legacyMigrated = await page.evaluate(() => ({
  inputValue: document.querySelector('input[type="password"]').value,
  ssHas: (sessionStorage.getItem('nf:ai-key') || '').includes('sk-legacy-P203'),
  lsHas: (localStorage.getItem('novel-forge-app') || '').includes('sk-legacy-P203'),
}))
await page.fill('input[type="password"]', 'sk-test-P203-abcdef')
await page.waitForTimeout(300)
R.afterType = await page.evaluate(() => ({
  lsHas: (localStorage.getItem('novel-forge-app') || '').includes('sk-test-P203'),
  ssHas: (sessionStorage.getItem('nf:ai-key') || '').includes('sk-test-P203'),
}))
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('API Key'))
R.afterReload = await page.evaluate(() => ({
  inputValue: document.querySelector('input[type="password"]').value,
  lsHas: (localStorage.getItem('novel-forge-app') || '').includes('sk-'),
  hint: (document.body.innerText.match(/只存本次会话[^\n]*/) || [''])[0],
}))
const p2 = await page.context().newPage()
await p2.goto(BASE + '#/ai', { waitUntil: 'domcontentloaded' })
await p2.waitForFunction(() => document.body.innerText.includes('API Key'))
R.freshTab = await p2.evaluate(() => document.querySelector('input[type="password"]').value)
await p2.close()
await shot(page, 'p203-ai-key')
console.log(JSON.stringify(R, null, 2))
await browser.close()

