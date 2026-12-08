import { launch, BASE, shot } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const ROUTES = ['overview', 'projects', 'setup', 'verify', 'direction', 'setting', 'outline', 'chapters', 'characters', 'foreshadows', 'manuscript', 'ops', 'revision', 'ai']
const { browser, page } = await launch()
const R = { errors: [], routes: [], palette: null }
page.on('pageerror', (e) => R.errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') R.errors.push('console: ' + m.text().slice(0, 120)) })
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 40 })
await setCurrent(page, s.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('九阶段流水线'), null, { timeout: 60000 })
for (const r of ROUTES) {
  await page.evaluate((route) => { location.hash = '#/' + route }, r)
  await page.waitForTimeout(700)
  const info = await page.evaluate(() => ({
    crashed: document.body.innerText.includes('页面出错了'),
    noProject: document.body.innerText.includes('还没有选择项目'),
    len: document.body.innerText.replace(/\s+/g, '').length,
  }))
  R.routes.push({ route: r, ...info })
}
await page.evaluate(() => { location.hash = '#/overview' })
await page.waitForTimeout(500)
const ol = (await page.evaluate(() => document.body.innerText.replace(/\s+/g, '').length))
await page.keyboard.press('Control+k')
await page.waitForTimeout(500)
R.palette = { overviewLen: ol, opened: await page.evaluate(() => !!document.querySelector('[role="dialog"], input[placeholder]')) }
if (R.palette.opened) {
  await page.keyboard.type('12')
  await page.waitForTimeout(600)
  R.palette.hits = await page.evaluate(() => (document.body.innerText.match(/第\s*1[0-9]\s*章/g) || []).slice(0, 3))
  await page.keyboard.press('Enter')
  await page.waitForTimeout(800)
  R.palette.afterEnter = page.url().split('#')[1]
  R.palette.crashed = await page.evaluate(() => document.body.innerText.includes('页面出错了'))
}
await shot(page, 'p206-routes')
console.log(JSON.stringify(R, null, 2))
await browser.close()
