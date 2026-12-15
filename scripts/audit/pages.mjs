/**
 * 15 页冒烟：每页开一次，记打开耗时、控件数、正文长度、页面异常。
 * 判红条件只有一条：任何一页出现 pageerror。耗时只报数，不当阈值（机器差异太大）。
 */
import { auditContext, seedBook, sidebarWords, sleep } from './harness.mjs'

export const ROUTES = [
  'overview', 'projects', 'setup', 'verify', 'direction', 'setting', 'outline', 'chapters',
  'characters', 'foreshadows', 'manuscript', 'ops', 'revision', 'ai', 'settings',
]

export async function runPages(browser, base, { chapters = 300 } = {}) {
  const ctx = await auditContext(browser)
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)))

  await page.goto(`${base}/#/projects`, { waitUntil: 'domcontentloaded' })
  await sleep(500)
  await seedBook(page, { chapters })
  await page.reload({ waitUntil: 'domcontentloaded' })
  // 强制登录后可能是项目库，也可能停在「进入工作台」；两种都等，别用瞬时 count 赌
  await page.waitForFunction(
    () => !!document.querySelector('article') || document.body.innerText.includes('进入工作台'),
    null,
    { timeout: 15000 },
  )
  if (!(await page.locator('article').count())) {
    await page.getByRole('button', { name: '进入工作台' }).click()
    await sleep(500)
    await page.goto(`${base}/#/projects`, { waitUntil: 'domcontentloaded' })
    await sleep(500)
  }
  await page.waitForSelector('article', { timeout: 20000 })
  await page.locator('article').first().click()
  await sleep(800)
  const words = await sidebarWords(page)

  const rows = []
  for (const r of ROUTES) {
    errors.length = 0
    const t0 = Date.now()
    await page.goto(`${base}/#/${r}`, { waitUntil: 'domcontentloaded' })
    await sleep(700)
    const info = await page.evaluate(() => {
      const t = document.body.innerText
      return {
        textLen: t.length,
        controls: document.querySelectorAll('input,textarea,select,button').length,
        empty: /还没有|空空如也|暂无/.test(t),
      }
    })
    rows.push({ route: r, openMs: Date.now() - t0, ...info, errors: errors.slice(0, 3) })
  }

  await ctx.close()
  const bad = rows.filter((r) => r.errors.length)
  return { rows, bad, words }
}
