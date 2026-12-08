import { launch, BASE, shot } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
import fs from 'node:fs'
import path from 'node:path'

const OUT = path.resolve(import.meta.dirname, 'results')
fs.mkdirSync(OUT, { recursive: true })
const R = { errors: [] }
const { browser, ctx, page } = await launch()
page.on('pageerror', (e) => R.errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') R.errors.push('console: ' + m.text()) })

await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const seeded = await seed(page, { books: 1, chapters: 300 })
await setCurrent(page, seeded.projectIds[0])

// grow to 100 people / 300 edges
await page.evaluate(async () => {
  const now = Date.now()
  const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
  const PID = 100
  const rows = { characters: [], relations: [] }
  for (let i = 30; i < 100; i++) {
    rows.characters.push({ id: PID * 1000 + i, projectId: PID, name: '配角' + i, aliases: [], role: i % 3 ? '配角' : '对手', want: '', obstacle: '', relationCurve: '', firstChapter: 1 + (i % 50), createdAt: now, updatedAt: now })
  }
  for (let i = 60; i < 300; i++) {
    rows.relations.push({ id: PID * 1000 + 500 + i, projectId: PID, fromId: PID * 1000 + (i % 100), toId: PID * 1000 + ((i * 7 + 3) % 100), type: '同门', sinceChapter: 1 + (i % 99), note: '', createdAt: now, updatedAt: now })
  }
  const names = Object.keys(rows)
  await new Promise((res) => { const tx = db.transaction(names, 'readwrite'); for (const n of names) for (const r of rows[n]) tx.objectStore(n).put(r); tx.oncomplete = res })
  db.close()
})

await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('h1')

// ---- pedigree with 100 people / 300 edges ----
{
  const t0 = Date.now()
  await page.evaluate(() => { location.hash = '#/characters' })
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, { timeout: 120000 })
  await page.waitForFunction(() => (document.querySelector('main')?.innerText || '').includes('有连线的'), null, { timeout: 120000 })
  const ready = Date.now() - t0
  await page.waitForTimeout(600)
  const info = await page.evaluate(() => ({
    nodes: document.getElementsByTagName('*').length,
    svgNodes: document.querySelectorAll('svg *').length,
    inputs: document.querySelectorAll('main input, main textarea').length,
    text: (document.querySelector('main')?.innerText || '').slice(0, 260).replace(/\n/g, ' | '),
  }))
  R.pedigree100 = { readyMs: ready, ...info }
  await shot(page, 'pedigree-100')
}

// ---- 10k-char chapter typing ----
{
  const t0 = Date.now()
  await page.evaluate(() => { location.hash = '#/manuscript?index=1' })
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, { timeout: 120000 })
  await page.waitForSelector('textarea', { timeout: 120000 })
  R.longChapter = { openMs: Date.now() - t0, chars: await page.evaluate(() => document.querySelector('textarea').value.replace(/\s+/g, '').length) }

  await page.locator('textarea').click()
  await page.keyboard.press('Control+End')
  const frames = await page.evaluate(async () => {
    const gaps = []
    let last = performance.now()
    let stop = false
    const loop = (t) => { gaps.push(t - last); last = t; if (!stop) requestAnimationFrame(loop) }
    requestAnimationFrame(loop)
    await new Promise((r) => setTimeout(r, 3000))
    stop = true
    const s = [...gaps].sort((a, b) => a - b)
    return { frames: gaps.length, p50: +s[Math.floor(s.length / 2)].toFixed(1), p95: +s[Math.floor(s.length * 0.95)].toFixed(1), worst: +s[s.length - 1].toFixed(1) }
  })
  // type 30 sentences, measure wall time per insert
  const t1 = Date.now()
  for (let i = 0; i < 30; i++) {
    await page.keyboard.insertText('他又往前走了半步，灯下的影子跟着挪了一寸。')
  }
  R.longChapter.typing30Ms = Date.now() - t1
  R.longChapter.framesDuringIdle = frames
  await page.waitForTimeout(1200)
  R.longChapter.afterChars = await page.evaluate(() => document.querySelector('textarea').value.replace(/\s+/g, '').length)
  await shot(page, 'long-chapter')
}

// ---- dark + narrow ----
{
  await page.getByRole('button', { name: /切到深色|切到浅色/ }).first().click().catch(() => {})
  await page.waitForTimeout(600)
  await shot(page, 'theme-toggled')
  await page.setViewportSize({ width: 860, height: 900 })
  await page.evaluate(() => { location.hash = '#/overview' })
  await page.waitForTimeout(900)
  const narrow = await page.evaluate(() => ({
    bottomBar: !!document.querySelector('nav.fixed.inset-x-0.bottom-0'),
    drawerBtn: !!document.querySelector('[aria-label="打开导航"]'),
    overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
    scrollW: document.documentElement.scrollWidth,
    viewW: window.innerWidth,
  }))
  R.narrow860 = narrow
  await shot(page, 'narrow-860')
}

fs.writeFileSync(path.join(OUT, 'extra.json'), JSON.stringify(R, null, 2))
console.log(JSON.stringify(R, null, 2))
await browser.close()
