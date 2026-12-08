import { launch, BASE, shot } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const FIX = 'C:/Users/Administrator/AppData/Local/Temp/nf-shots/restore2000.json'
const { browser, page } = await launch()
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 3 })
await setCurrent(page, s.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
await page.setInputFiles('input[type="file"]', FIX)
await page.waitForFunction(() => document.body.innerText.includes('导入会覆盖当前库'), null, { timeout: 30000 })
await page.getByRole('button', { name: /先备份再导入/ }).click()
await page.waitForTimeout(120)
await shot(page, 'p205-restore-progress')
console.log('shot ok')
await browser.close()
