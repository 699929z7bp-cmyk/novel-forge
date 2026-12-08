import { launch, BASE, shot } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const R = { checks: {}, errors: [] }
const { browser, page } = await launch()
page.on('pageerror', (e) => R.errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') R.errors.push('console: ' + m.text().slice(0, 160)) })
const guard = async (n, fn) => { try { await fn() } catch (e) { R.checks[n] = { FAILED: String(e).split('\n')[0] } } }
const open = async (i) => {
  await page.evaluate((n) => { location.hash = '#/manuscript?index=' + n }, i)
  await page.waitForFunction(() => (document.querySelector('#manuscript-body')?.value || '').length > 10, null, { timeout: 60000 })
  await page.waitForTimeout(450)
}
const val = () => page.evaluate(() => document.querySelector('#manuscript-body').value)

await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 60 })
await setCurrent(page, s.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('项目库'), null, { timeout: 60000 })
await open(5)

// 1) 按键 → 「已存」出现
await guard('latency', async () => {
  const t0 = Date.now()
  await page.locator('#manuscript-body').click()
  await page.keyboard.type('落库计时' + Date.now())
  await page.waitForFunction(() => (document.body.innerText || '').includes('已存'), null, { timeout: 5000 })
  R.checks.latency = { ms: Date.now() - t0 }
})

// 2) 打完立刻切章再回来（切章走立刻 flush）
await guard('switchFlush', async () => {
  const mark = '切章兜底' + Date.now()
  await page.keyboard.type(mark)
  await page.keyboard.press('Alt+ArrowRight')
  await page.waitForTimeout(700)
  await page.keyboard.press('Alt+ArrowLeft')
  await page.waitForTimeout(900)
  R.checks.switchFlush = { ok: (await val()).includes(mark) }
})

// 3) 打完 50ms 内刷新（崩溃近似）：reload 后回到同一章，内容自动写回
await guard('reloadFlush', async () => {
  const mark = '关页兜底' + Date.now()
  await page.locator('#manuscript-body').click()
  await page.keyboard.type(mark)
  const lenBefore = (await val()).length
  await page.waitForTimeout(50)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.body.innerText.includes('项目库'), null, { timeout: 60000 })
  await open(5)
  await page.waitForTimeout(1500)
  const v = await val()
  R.checks.reloadFlush = { ok: v.includes(mark), lenBefore, lenAfter: v.length, rescueLeft: await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('nf:rescue:1')).length) }
})

// 4) 正常打字 600ms 后已落库，localStorage 里不留垃圾
await guard('noResidue', async () => {
  await page.locator('#manuscript-body').click()
  await page.keyboard.type('正常输入')
  await page.waitForTimeout(900)
  R.checks.noResidue = { rescueKeys: await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('nf:rescue:1')).length) }
})
await shot(page, 'p105-after')
console.log(JSON.stringify(R, null, 2))
await browser.close()
