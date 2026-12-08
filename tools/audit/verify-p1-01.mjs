import { launch, BASE, shot } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const R = { checks: {}, errors: [] }
const { browser, page } = await launch()
page.on('pageerror', (e) => R.errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') R.errors.push('console: ' + m.text()) })
const guard = async (name, fn) => { try { await fn() } catch (e) { R.checks[name] = { FAILED: String(e).split('\n')[0] } } }
const goChapters = async () => {
  await page.evaluate(() => { location.hash = '#/chapters' })
  await page.waitForFunction(() => (document.querySelector('main')?.innerText || '').includes('节奏带'), null, { timeout: 60000 })
  await page.waitForTimeout(800)
}

await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 300 })
await setCurrent(page, s.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('h1')
await goChapters()

const read = () => page.evaluate(() => {
  const t = document.querySelector('table')
  const sc = t?.closest('div.overflow-auto')
  const rows = [...(t?.querySelectorAll('tbody tr[data-ch]') || [])]
  return { hasTable: !!t, domRows: rows.length, first: rows[0]?.getAttribute('data-ch'), last: rows[rows.length - 1]?.getAttribute('data-ch'),
    scrollTop: sc ? Math.round(sc.scrollTop) : null, scrollH: sc?.scrollHeight, clientH: sc?.clientHeight, nodes: document.getElementsByTagName('*').length }
})
R.checks.initial = await read(); await shot(page, 'p101-initial')

await guard('bottom', async () => {
  await page.evaluate(() => { const sc = document.querySelector('table').closest('div.overflow-auto'); sc.scrollTop = sc.scrollHeight })
  await page.waitForTimeout(900); R.checks.bottom = await read(); await shot(page, 'p101-bottom')
})
await guard('middle', async () => {
  await page.evaluate(() => { const sc = document.querySelector('table').closest('div.overflow-auto'); sc.scrollTop = Math.round(sc.scrollHeight * 0.5) })
  await page.waitForTimeout(700); R.checks.middle = await read()
})
// 节奏带格子 = 真正的 jumpTo
await guard('jump', async () => {
  const cell = page.locator('main button[title]').nth(199)
  R.checks.jumpLabel = await cell.getAttribute('title')
  await cell.click()
  await page.waitForTimeout(1400)
  R.checks.jump = await page.evaluate(() => {
    const tr = [...document.querySelectorAll('table tbody tr[data-ch]')].find((r) => r.className.includes('bg-brand/[0.05]'))
    if (!tr) return { ok: false, reason: 'no flashed row in window' }
    const r = tr.getBoundingClientRect()
    const sc = tr.closest('div.overflow-auto').getBoundingClientRect()
    return { ok: r.top >= sc.top - 8 && r.bottom <= sc.bottom + 8, ch: tr.getAttribute('data-ch'), domRows: document.querySelectorAll('table tbody tr[data-ch]').length }
  })
  await shot(page, 'p101-jump')
})
await guard('enter', async () => {
  const from = await page.evaluate(() => { const r = document.querySelector('table tbody tr[data-ch]'); r.scrollIntoView({ block: 'center' }); return Number(r.getAttribute('data-ch')) })
  await page.waitForTimeout(300)
  await page.locator(`table tbody tr[data-ch="${from}"] td:nth-child(2) input`).click()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(600)
  R.checks.enter = await page.evaluate((from) => ({ from, tag: document.activeElement?.tagName, row: document.activeElement?.closest?.('tr[data-ch]')?.getAttribute('data-ch') }), from)
})
// 窗口边界回车：滚到最底，在最后一章按 Enter 应把窗口前推并聚焦新行（若无下一章则焦点留在末尾）
await guard('enterAtBottom', async () => {
  await page.evaluate(() => { const sc = document.querySelector('table').closest('div.overflow-auto'); sc.scrollTop = sc.scrollHeight })
  await page.waitForTimeout(800)
  const lastCh = await page.evaluate(() => [...document.querySelectorAll('table tbody tr[data-ch]')].pop()?.getAttribute('data-ch'))
  await page.locator(`table tbody tr[data-ch="${lastCh}"] td:nth-child(2) input`).click()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(800)
  R.checks.enterAtBottom = { lastCh }
})
await guard('add', async () => {
  R.checks.add = { rowsBefore: await page.locator('table tbody tr[data-ch]').count() }
  await page.locator('button:has-text("新增章节")').first().click()
  await page.waitForTimeout(1800)
  R.checks.add.after = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('table tbody tr[data-ch]')]
    const last = rows[rows.length - 1]
    return { lastCh: last?.getAttribute('data-ch'), focusedTag: document.activeElement?.tagName, focusedInLast: !!document.activeElement?.closest?.(`tr[data-ch="${last?.getAttribute('data-ch')}"]`), domRows: rows.length }
  })
  await shot(page, 'p101-add')
})
await guard('narrow', async () => {
  await page.setViewportSize({ width: 700, height: 900 })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForSelector('h1')
  await goChapters()
  R.checks.narrow = await page.evaluate(() => ({ table: !!document.querySelector('table'), cards: document.querySelectorAll('main .md\\:hidden > div').length, nodes: document.getElementsByTagName('*').length }))
  await shot(page, 'p101-narrow')
})
console.log(JSON.stringify(R, null, 2))
await browser.close()

