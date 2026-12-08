import { launch, BASE, shot } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
import fs from 'node:fs'
import path from 'node:path'

const KQ = (Number(process.argv[process.argv.indexOf('--chapters') + 1]) || 10) >= 1000 ? '第1000章' : '第5章'
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? Number(process.argv[i + 1]) : d }
const BOOKS = arg('books', 1)
const CHAPS = arg('chapters', 10)
const LABEL = BOOKS + 'x' + CHAPS
const OUT = path.resolve(import.meta.dirname, 'results')
fs.mkdirSync(OUT, { recursive: true })

const R = { label: LABEL, books: BOOKS, chapters: CHAPS, steps: {}, errors: [] }
const log = (k, v) => { R.steps[k] = v; console.log(k, JSON.stringify(v)) }
const t = () => Date.now()

const { browser, ctx, page } = await launch()
page.on('pageerror', (e) => R.errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') R.errors.push('console: ' + m.text()) })
await ctx.addInitScript(() => {
  window.__lt = []
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push(Math.round(e.duration)) }).observe({ entryTypes: ['longtask'] })
  } catch {}
})

const quiet = async (ms = 120) => {
  await page.evaluate((q) => new Promise((res) => {
    let last = performance.now()
    const obs = new MutationObserver(() => { last = performance.now() })
    obs.observe(document.body, { childList: true, subtree: true, characterData: true })
    const tick = () => { if (performance.now() - last > q) { obs.disconnect(); res(true) } else setTimeout(tick, 20) }
    setTimeout(tick, 20)
  }), ms)
}
const drainLong = () => page.evaluate(() => { const a = window.__lt.slice(); window.__lt = []; return a })
const noSkeleton = () => page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, { timeout: 60000 })

async function cold(route) {
  await page.goto('about:blank')
  const t0 = t()
  await page.goto(BASE + '#/' + route, { waitUntil: 'domcontentloaded' })
  return { t0 }
}
async function appNav(href) {
  const t0 = t()
  await page.evaluate((h) => { location.hash = h }, '#' + href)
  try {
    await page.waitForFunction((h) => location.hash.startsWith(h), '#' + href, { timeout: 20000 })
  } catch (e) {
    console.error('NAV_FAIL want=' + href + ' got=' + (await page.evaluate(() => location.hash)))
    throw e
  }
  return { t0 }
}

// ---------- seed ----------
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const seeded = await seed(page, { books: BOOKS, chapters: CHAPS })
const PID = seeded.projectIds[0]
await setCurrent(page, PID)
log('seed', { counts: seeded.counts, writeMs: seeded.writeMs, contentMB: seeded.contentMB })

// ---------- 1 cold overview ----------
{
  const { t0 } = await cold('overview')
  await page.waitForFunction(() => (document.querySelector('h1')?.textContent || '').includes('沈砚渡川录'), null, { timeout: 60000 })
  const h1ms = t() - t0
  const t1 = t(); await quiet(120); const settle = t() - t1
  log('overviewCold', { h1VisibleMs: h1ms, settleMs: settle, totalMs: h1ms + settle, longTasks: await drainLong() })
  await shot(page, 'ov-' + LABEL)
}

// ---------- 2 project library ----------
{
  const { t0 } = await cold('projects')
  await page.waitForFunction(() => document.querySelector('main')?.innerText.includes('沈砚渡川录'), null, { timeout: 60000 }).catch(() => {})
  const first = t() - t0
  const t1 = t(); await quiet(120); const settle = t() - t1
  log('projectsCold', { firstContentMs: first, settleMs: settle, totalMs: first + settle, longTasks: await drainLong() })
  await shot(page, 'proj-' + LABEL)
}

// ---------- 3 switch book ----------
if (BOOKS > 1) {
  const t0 = t()
  await page.locator('button', { hasText: '总览' }).nth(1).click()
  await page.waitForFunction(() => (document.querySelector('h1')?.textContent || '').includes('并行之书2'), null, { timeout: 60000 })
  log('switchBook', { ms: t() - t0, longTasks: await drainLong() })
}

// ---------- 4 chapter plan (in-app nav) ----------
{
  const { t0 } = await appNav('/chapters')
  await noSkeleton()
  await page.waitForFunction(() => document.querySelectorAll('table tbody tr').length > 5, null, { timeout: 60000 })
  const first = t() - t0
  const counts = await page.evaluate(() => ({ tr: document.querySelectorAll('table tbody tr').length, td: document.querySelectorAll('table td').length, nodes: document.getElementsByTagName('*').length }))
  await quiet(150)
  log('chapterPlan', { readyMs: first, totalMs: t() - t0, ...counts, longTasks: await drainLong() })
  await shot(page, 'plan-' + LABEL)

  const fps = await page.evaluate(async () => {
    const sc = document.querySelector('table').parentElement
    const frames = []
    let stop = false
    const loop = (x) => { frames.push(x); if (!stop) requestAnimationFrame(loop) }
    requestAnimationFrame(loop)
    const start = performance.now()
    while (performance.now() - start < 2000) {
      sc.scrollTop += 600
      await new Promise((r) => setTimeout(r, 30))
    }
    stop = true
    await new Promise((r) => setTimeout(r, 80))
    const d = []
    for (let i = 1; i < frames.length; i++) d.push(frames[i] - frames[i - 1])
    const sorted = [...d].sort((a, b) => a - b)
    const avg = d.reduce((s, x) => s + x, 0) / (d.length || 1)
    return {
      frames: frames.length,
      fps: +(1000 / avg).toFixed(1),
      p95FrameMs: +(sorted[Math.floor(sorted.length * 0.95)] || 0).toFixed(1),
      worstFrameMs: +(sorted[sorted.length - 1] || 0).toFixed(1),
      scrollHeight: sc.scrollHeight,
      clientHeight: sc.clientHeight,
      scrollable: sc.scrollHeight > sc.clientHeight,
    }
  })
  log('chapterPlanScroll', { ...fps, longTasks: await drainLong() })
}

// ---------- 5 Ctrl+K ----------
{
  await page.keyboard.press('Control+k')
  await page.waitForSelector('input[placeholder*="去哪儿"]', { timeout: 30000 })
  await quiet(80)
  const t0 = t()
  await page.locator('input[placeholder*="去哪儿"]').fill(KQ)
  await page.waitForSelector('[data-idx="0"]', { timeout: 30000 })
  const ms = t() - t0
  const first = await page.locator('[data-idx="0"]').innerText()
  log('commandPalette', { firstResultMs: ms, firstResult: first.replace(/\n/g, ' '), longTasks: await drainLong() })
  await shot(page, 'k-' + LABEL)
  await page.keyboard.press('Escape')
}

// ---------- 6 manuscript ----------
{
  const { t0 } = await appNav('/manuscript?index=5')
  await noSkeleton()
  await page.waitForSelector('textarea', { timeout: 60000 })
  const openMs = t() - t0
  await page.locator('textarea').click()
  await page.keyboard.press('Control+End')
  const t1 = t()
  await page.keyboard.insertText('测试插入的一段文字，用来量落库延迟。')
  const chId = PID * 10000 + 5
  let wroteAt = null
  for (let i = 0; i < 150; i++) {
    const tail = await page.evaluate(async (id) => {
      const db = await new Promise((res, rej) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
      const row = await new Promise((res, rej) => { const tx = db.transaction('chapters', 'readonly'); const q = tx.objectStore('chapters').get(id); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error) })
      db.close()
      return row ? row.content.slice(-12) : ''
    }, chId)
    if (tail.includes('落库延迟')) { wroteAt = t() - t1; break }
    await page.waitForTimeout(20)
  }
  log('manuscript', { openMs, autosaveLatencyMs: wroteAt, longTasks: await drainLong() })
  await shot(page, 'ms-' + LABEL)

  const before = await page.locator('textarea').inputValue()
  const t2 = t()
  await page.keyboard.press('Alt+ArrowRight')
  await page.waitForFunction((prev) => document.querySelector('textarea')?.value !== prev, before, { timeout: 30000 })
  log('chapterFlip', { ms: t() - t2 })
}

// ---------- 7 revision full scan ----------
{
  const { t0 } = await appNav('/revision')
  await noSkeleton()
  await quiet(200)
  log('revision', {
    scanMs: t() - t0,
    longTasks: await drainLong(),
    text: (await page.evaluate(() => document.querySelector('main')?.innerText || '')).slice(0, 200).replace(/\n/g, ' | '),
  })
  await shot(page, 'rev-' + LABEL)
}

// ---------- 8 exports ----------
{
  const { t0: _ } = await appNav('/manuscript')
  await noSkeleton()
  await page.waitForSelector('textarea', { timeout: 60000 })
  for (const [key, label] of [['txt', 'TXT 纯文本'], ['docx', 'Word（.docx）'], ['epub', 'EPUB 电子书']]) {
    const t0 = t()
    await page.getByRole('button', { name: '导出', exact: true }).click()
    const [dl] = await Promise.all([
      page.waitForEvent('download', { timeout: 180000 }),
      page.locator('button', { hasText: label }).first().click(),
    ])
    const ms = t() - t0
    const p = await dl.path()
    log('export-' + key, { ms, sizeMB: p ? +(fs.statSync(p).size / 1048576).toFixed(2) : 0, name: dl.suggestedFilename() })
    await page.waitForTimeout(400)
  }
}

// ---------- 9 backup ----------
{
  const t0 = t()
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 240000 }),
    page.getByRole('button', { name: '备份', exact: true }).first().click(),
  ])
  const ms = t() - t0
  const p = await dl.path()
  R.backupFile = p
  R.backupBytes = p ? fs.statSync(p).size : 0
  log('backup', { ms, sizeMB: p ? +(fs.statSync(p).size / 1048576).toFixed(2) : 0, name: dl.suggestedFilename() })
}

// ---------- 10 storage ----------
{
  const s = await page.evaluate(async () => {
    const e = await navigator.storage.estimate()
    const m = performance.memory || {}
    return {
      quotaMB: Math.round(e.quota / 1048576),
      usageMB: +(e.usage / 1048576).toFixed(2),
      idbMB: +((e.usageDetails?.indexedDB ?? 0) / 1048576).toFixed(2),
      heapUsedMB: m.usedJSHeapSize ? +(m.usedJSHeapSize / 1048576).toFixed(1) : null,
      domNodes: document.getElementsByTagName('*').length,
    }
  })
  log('storage', s)
}

const file = path.join(OUT, LABEL + '.json')
fs.writeFileSync(file, JSON.stringify(R, null, 2))
console.log('RESULT_FILE', file)
await browser.close()





