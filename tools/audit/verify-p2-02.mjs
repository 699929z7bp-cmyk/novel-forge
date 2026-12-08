import { launch, BASE, shot } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const R = { checks: {}, errors: [] }
const { browser, page } = await launch()
page.on('pageerror', (e) => R.errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') R.errors.push('console: ' + m.text().slice(0, 140)) })
const count = () =>
  page.evaluate(async () => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => res(r.result)
      r.onerror = () => rej(r.error)
    })
    return await new Promise((res, rej) => {
      const tx = db.transaction('projects', 'readonly')
      const g = tx.objectStore('projects').count()
      g.onsuccess = () => res(g.result)
      g.onerror = () => rej(g.error)
    })
  })

await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 10 })
await setCurrent(page, s.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('项目库'), null, { timeout: 60000 })
await page.evaluate(() => { location.hash = '#/projects' })
await page.waitForTimeout(800)

// 1) 空名：按钮禁用
await page.getByRole('button', { name: /新建项目/ }).first().click()
await page.waitForTimeout(300)
const input = page.locator('input[placeholder*="规则怪谈"]')
R.checks.emptyDisabled = await page.getByRole('button', { name: '创建并进入选题' }).isDisabled()

// 2) 超长：maxLength 截断
await input.fill('长'.repeat(60))
R.checks.maxLen = (await input.inputValue()).length

// 3) 重名：二次确认
await input.fill('沈砚渡川录')
const before = await count()
await page.getByRole('button', { name: '创建并进入选题' }).click()
await page.waitForTimeout(400)
R.checks.dupWarn = (await page.evaluate(() => document.body.innerText)).includes('已经有一本叫《沈砚渡川录》')
R.checks.countAfterDup = { before, after: await count() }
await shot(page, 'p202-dup-warn')

// 4) 确认新建
await page.getByRole('button', { name: '还是新建' }).click()
await page.waitForTimeout(900)
R.checks.countAfterForce = await count()
R.checks.landedSetup = page.url().includes('/setup')

// 5) 改名后再建：不该再弹确认
await page.evaluate(() => { location.hash = '#/projects' })
await page.waitForTimeout(600)
await page.getByRole('button', { name: /新建项目/ }).first().click()
await page.waitForTimeout(300)
await page.locator('input[placeholder*="规则怪谈"]').fill('第二本不重名')
await page.getByRole('button', { name: '创建并进入选题' }).click()
await page.waitForTimeout(900)
R.checks.uniqueOk = (await count()) === 3
await shot(page, 'p202-after')
console.log(JSON.stringify(R, null, 2))
await browser.close()
