import { launch, BASE, shot } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
const R = { checks: {}, errors: [] }
const { browser, page } = await launch()
page.on('pageerror', (e) => R.errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') R.errors.push('console: ' + m.text().slice(0, 200)) })
const guard = async (n, fn) => { try { await fn() } catch (e) { R.checks[n] = { FAILED: String(e).split('\n')[0] } } }

await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 2000 })
await setCurrent(page, s.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('h1')
await page.waitForTimeout(600)

// 打开第 1 章：计时 + DOM
const t0 = Date.now()
await page.evaluate(() => { location.hash = '#/manuscript?index=1' })
await page.waitForFunction(() => { const t = document.querySelector('#manuscript-body'); return !!t && (t.textContent || '').length > 10 }, null, { timeout: 60000 })
R.checks.openMs = Date.now() - t0
await page.waitForTimeout(900)
R.checks.initial = await page.evaluate(() => {
  const list = document.querySelector('[role="listbox"]')
  return {
    nodes: document.getElementsByTagName('*').length,
    listButtons: list.querySelectorAll('button[role="option"]').length,
    listNodes: list.getElementsByTagName('*').length,
    listScrollH: list.scrollHeight,
    listH: list.clientHeight,
    firstRow: list.querySelector('button[role="option"]')?.innerText.replace(/\n/g, ' '),
  }
})
await shot(page, 'p102-after-open')

// 目录滚到底 → 末章出现 → 点它
await guard('scrollBottom', async () => {
  await page.evaluate(() => { const l = document.querySelector('[role="listbox"]'); l.scrollTop = l.scrollHeight })
  await page.waitForTimeout(700)
  R.checks.bottom = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('[role="listbox"] button[role="option"]')]
    return { last: rows[rows.length - 1]?.innerText.replace(/\n/g, ' '), rows: rows.length }
  })
  await page.locator('[role="listbox"] button[role="option"]').last().click()
  await page.waitForTimeout(700)
  R.checks.pickLast = await page.evaluate(() => ({
    active: document.querySelector('[data-active="true"]')?.innerText.replace(/\n/g, ' '),
    header: document.querySelector('#manuscript-body')?.previousElementSibling?.textContent?.slice(0, 40),
    bodyLen: (document.querySelector('#manuscript-body')?.textContent || '').length,
  }))
  await shot(page, 'p102-last-chapter')
})

// URL 直跳第 1500 章：目录要把它带进窗口
await guard('jump1500', async () => {
  await page.evaluate(() => { location.hash = '#/manuscript?index=1500' })
  await page.waitForTimeout(1200)
  R.checks.jump1500 = await page.evaluate(() => {
    const a = document.querySelector('[data-active="true"]')
    const list = document.querySelector('[role="listbox"]')
    if (!a) return { ok: false }
    const r = a.getBoundingClientRect(); const lr = list.getBoundingClientRect()
    return { ok: r.top >= lr.top - 2 && r.bottom <= lr.bottom + 2, row: a.innerText.replace(/\n/g, ' '), bodyLen: (document.querySelector('#manuscript-body')?.textContent || '').length }
  })
  await shot(page, 'p102-jump1500')
})

// 键盘：↓ 走位、回车进正文
await guard('keyboard', async () => {
  await page.locator('[role="listbox"]').focus()
  const before = await page.evaluate(() => document.querySelector('[data-active="true"]')?.innerText.replace(/\n/g, ' '))
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(500)
  const after = await page.evaluate(() => document.querySelector('[data-active="true"]')?.innerText.replace(/\n/g, ' '))
  await page.keyboard.press('Enter')
  await page.waitForTimeout(400)
  R.checks.keyboard = { before, after, focused: await page.evaluate(() => document.activeElement?.id) }
})

// 筛选 + 搜索
await guard('filter', async () => {
  await page.locator('button:has-text("未写")').first().click()
  await page.waitForTimeout(600)
  R.checks.filterEmpty = await page.evaluate(() => ({
    listText: (document.querySelector('[role="listbox"]')?.innerText || '').slice(0, 60).replace(/\n/g, '|'),
    buttons: document.querySelectorAll('[role="listbox"] button[role="option"]').length,
  }))
  await page.locator('button:has-text("全部")').first().click()
  await page.waitForTimeout(400)
  await page.locator('input[placeholder="搜章号 / 标题"]').fill('1500')
  await page.waitForTimeout(700)
  R.checks.search = await page.evaluate(() => ({
    buttons: document.querySelectorAll('[role="listbox"] button[role="option"]').length,
    text: (document.querySelector('[role="listbox"]')?.innerText || '').replace(/\n/g, '|').slice(0, 60),
  }))
  await shot(page, 'p102-search')
  await page.locator('input[placeholder="搜章号 / 标题"]').fill('')
  await page.waitForTimeout(400)
})

// 写作仍能自动保存
await guard('autosave', async () => {
  await page.locator('#manuscript-body').click()
  await page.keyboard.type('窗口化后仍然能写。')
  await page.waitForTimeout(1400)
  const t = await page.evaluate(() => document.querySelector('#manuscript-body')?.textContent || '')
  R.checks.autosave = { typed: t.includes('窗口化后仍然能写。') }
})

console.log(JSON.stringify(R, null, 2))
await browser.close()
