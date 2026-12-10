/**
 * 独立审查用压测脚本（v2）。只读源码；数据全部由本脚本在浏览器里生成。
 * 与 bench.mjs 的差别：
 *  1) 现在进主界面要登录令牌，这里塞一个假 token 过门；云端请求全部 abort（相当于离线）
 *  2) 品牌已改名「墨稿」，等待条件不再找「小说工坊」
 *  3) 增测：打字流畅度（rAF 采样）、万字长章输入、删书级联清表核对
 *
 * 用法：node v2-bench.mjs --books 1 --chapters 2000 --label 1x2000
 */
import { launch, BASE, shot } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
import fs from 'node:fs'
import path from 'node:path'

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? Number(process.argv[i + 1]) : d }
const BOOKS = arg('books', 1)
const CHAPS = arg('chapters', 2000)
const argLabel = process.argv.indexOf('--label') > 0 ? process.argv[process.argv.indexOf('--label') + 1] : ''
const LABEL = argLabel || BOOKS + 'x' + CHAPS
const OUT = path.resolve(import.meta.dirname, 'results')
fs.mkdirSync(OUT, { recursive: true })

const R = { label: LABEL, books: BOOKS, chapters: CHAPS, steps: {}, errors: [] }
const log = (k, v) => { R.steps[k] = v; console.log(k, JSON.stringify(v)) }
const t = () => Date.now()

const { browser, ctx, page } = await launch()
page.on('pageerror', (e) => R.errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') R.errors.push('console: ' + m.text().slice(0, 120)) })

await ctx.addInitScript(() => {
  try { localStorage.setItem('nf:sync-token', 'audit-fake-token') } catch {}
  window.__lt = []
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push(Math.round(e.duration)) }).observe({ entryTypes: ['longtask'] })
  } catch {}
})
await ctx.route('https://yawning-salamander-d4ca250310e92.api.tcloudbasegateway.com/**', (r) => r.abort())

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
async function appNav(href) {
  const t0 = t()
  await page.evaluate((h) => { location.hash = h }, '#' + href)
  await page.waitForFunction((h) => location.hash.startsWith(h), '#' + href, { timeout: 20000 })
  return t0
}

await page.goto(BASE + '#/overview', { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('墨稿'), null, { timeout: 40000 })
const seeded = await seed(page, { books: BOOKS, chapters: CHAPS })
const PID = seeded.projectIds[0]
await setCurrent(page, PID)
log('seed', { counts: seeded.counts, writeMs: seeded.writeMs, contentMB: seeded.contentMB })

// 1 总览冷启
{
  await page.goto('about:blank')
  const t0 = t()
  await page.goto(BASE + '#/overview', { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => (document.querySelector('h1')?.textContent || '').includes('沈砚渡川录'), null, { timeout: 60000 })
  const h1ms = t() - t0
  const t1 = t(); await quiet(120); const settle = t() - t1
  log('overviewCold', { h1VisibleMs: h1ms, settleMs: settle, totalMs: h1ms + settle, longTasks: await drainLong() })
  await shot(page, 'v2-ov-' + LABEL)
}

// 2 项目库冷启
{
  await page.goto('about:blank')
  const t0 = t()
  await page.goto(BASE + '#/projects', { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.querySelector('main')?.innerText.includes('沈砚渡川录'), null, { timeout: 60000 }).catch(() => {})
  const first = t() - t0
  const t1 = t(); await quiet(120); const settle = t() - t1
  log('projectsCold', { firstContentMs: first, settleMs: settle, totalMs: first + settle, longTasks: await drainLong() })
  await shot(page, 'v2-proj-' + LABEL)
}

// 3 切书
if (BOOKS > 1) {
  const t0 = t()
  await page.locator('button', { hasText: '总览' }).nth(1).click()
  await page.waitForFunction(() => (document.querySelector('h1')?.textContent || '').includes('并行之书2'), null, { timeout: 60000 })
  log('switchBook', { ms: t() - t0, longTasks: await drainLong() })
}

// 4 细纲
{
  const t0 = await appNav('/chapters')
  await noSkeleton()
  await page.waitForFunction(() => document.querySelectorAll('table tbody tr').length > 5, null, { timeout: 60000 })
  const first = t() - t0
  const counts = await page.evaluate(() => ({ tr: document.querySelectorAll('table tbody tr').length, td: document.querySelectorAll('table td').length, nodes: document.getElementsByTagName('*').length }))
  await quiet(150)
  log('chapterPlan', { readyMs: first, totalMs: t() - t0, ...counts, longTasks: await drainLong() })
  await shot(page, 'v2-plan-' + LABEL)

  const fps = await page.evaluate(async () => {
    const sc = document.querySelector('table').parentElement
    const frames = []; let stop = false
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
      frames: frames.length, fps: +(1000 / avg).toFixed(1),
      p95FrameMs: +(sorted[Math.floor(sorted.length * 0.95)] || 0).toFixed(1),
      worstFrameMs: +(sorted[sorted.length - 1] || 0).toFixed(1),
      scrollHeight: sc.scrollHeight, clientHeight: sc.clientHeight,
      scrollable: sc.scrollHeight > sc.clientHeight,
    }
  })
  log('chapterPlanScroll', { ...fps, longTasks: await drainLong() })
}

// 5 Ctrl+K
{
  const KQ = CHAPS >= 1000 ? '第1000章' : '第5章'
  await page.keyboard.press('Control+k')
  await page.waitForSelector('input[placeholder*="去哪儿"]', { timeout: 30000 })
  await quiet(80)
  const t0 = t()
  await page.locator('input[placeholder*="去哪儿"]').fill(KQ)
  await page.waitForSelector('[data-idx="0"]', { timeout: 30000 })
  const ms = t() - t0
  const first = await page.locator('[data-idx="0"]').innerText()
  log('commandPalette', { firstResultMs: ms, firstResult: first.replace(/\n/g, ' '), longTasks: await drainLong() })
  await shot(page, 'v2-k-' + LABEL)
  await page.keyboard.press('Escape')
}

// 6 正文：打开 / 落库 / 打字
{
  const t0 = await appNav('/manuscript?index=5')
  await noSkeleton()
  await page.waitForSelector('textarea', { timeout: 60000 })
  const openMs = t() - t0
  await page.locator('textarea').click()
  await page.keyboard.press('Control+End')
  const t1 = t()
  await page.keyboard.insertText('测试插入的一段文字，用来量落库延迟。')
  const chId = PID * 10000 + 5
  let wroteAt = null
  let pollCount = 0
  for (let i = 0; i < 200; i++) {
    pollCount = i
    const tail = await page.evaluate(async (id) => {
      const db = await new Promise((res, rej) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
      const row = await new Promise((res, rej) => { const tx = db.transaction('chapters', 'readonly'); const q = tx.objectStore('chapters').get(id); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error) })
      db.close()
      return row ? row.content.slice(-12) : ''
    }, chId)
    if (tail.includes('落库延迟')) { wroteAt = t() - t1; break }
    await page.waitForTimeout(10)
  }
  log('manuscript', { openMs, autosaveLatencyMs: wroteAt, polls: pollCount, longTasks: await drainLong() })
  await shot(page, 'v2-ms-' + LABEL)

  const typePerf = await page.evaluate(async () => {
    const ta = document.querySelector('textarea')
    ta.focus()
    ta.selectionStart = ta.selectionEnd = ta.value.length
    const frames = []; let stop = false
    const loop = (x) => { frames.push(x); if (!stop) requestAnimationFrame(loop) }
    requestAnimationFrame(loop)
    const t0 = performance.now()
    for (let i = 0; i < 60; i++) {
      ta.setRangeText('字', ta.value.length, ta.value.length, 'end')
      ta.dispatchEvent(new Event('input', { bubbles: true }))
      ta.selectionStart = ta.selectionEnd = ta.value.length
      await new Promise((r) => setTimeout(r, 25))
    }
    await new Promise((r) => setTimeout(r, 700))
    stop = true
    await new Promise((r) => setTimeout(r, 60))
    const d = []
    for (let i = 1; i < frames.length; i++) d.push(frames[i] - frames[i - 1])
    const sorted = [...d].sort((a, b) => a - b)
    const avg = d.reduce((s, x) => s + x, 0) / (d.length || 1)
    return {
      wallMs: Math.round(performance.now() - t0),
      frames: frames.length, fps: +(1000 / avg).toFixed(1),
      p95FrameMs: +(sorted[Math.floor(sorted.length * 0.95)] || 0).toFixed(1),
      worstFrameMs: +(sorted[sorted.length - 1] || 0).toFixed(1),
      droppedOver50: d.filter((x) => x > 50).length,
      words: ta.value.replace(/\s+/g, '').length,
    }
  })
  log('typing', { ...typePerf, longTasks: await drainLong() })

  const before = await page.locator('textarea').inputValue()
  const t2 = t()
  await page.keyboard.press('Alt+ArrowRight')
  await page.waitForFunction((prev) => document.querySelector('textarea')?.value !== prev, before, { timeout: 30000 })
  log('chapterFlip', { ms: t() - t2, longTasks: await drainLong() })
}

// 6b 万字长章
{
  const t0 = await appNav('/manuscript?index=1')
  await noSkeleton()
  await page.waitForSelector('textarea', { timeout: 60000 })
  const openMs = t() - t0
  const perf = await page.evaluate(async () => {
    const ta = document.querySelector('textarea')
    ta.focus()
    ta.selectionStart = ta.selectionEnd = ta.value.length
    const frames = []; let stop = false
    const loop = (x) => { frames.push(x); if (!stop) requestAnimationFrame(loop) }
    requestAnimationFrame(loop)
    const t0 = performance.now()
    for (let i = 0; i < 40; i++) {
      ta.setRangeText('把这一段字写进万字长章里。', ta.value.length, ta.value.length, 'end')
      ta.dispatchEvent(new Event('input', { bubbles: true }))
      ta.selectionStart = ta.selectionEnd = ta.value.length
      await new Promise((r) => setTimeout(r, 25))
    }
    await new Promise((r) => setTimeout(r, 800))
    stop = true
    await new Promise((r) => setTimeout(r, 60))
    const d = []
    for (let i = 1; i < frames.length; i++) d.push(frames[i] - frames[i - 1])
    const sorted = [...d].sort((a, b) => a - b)
    const avg = d.reduce((s, x) => s + x, 0) / (d.length || 1)
    return {
      words: ta.value.replace(/\s+/g, '').length, wallMs: Math.round(performance.now() - t0),
      fps: +(1000 / avg).toFixed(1),
      p95FrameMs: +(sorted[Math.floor(sorted.length * 0.95)] || 0).toFixed(1),
      worstFrameMs: +(sorted[sorted.length - 1] || 0).toFixed(1),
      droppedOver50: d.filter((x) => x > 50).length,
    }
  })
  log('longChapter', { openMs, ...perf, longTasks: await drainLong() })
}

// 7 修订全量扫描
{
  const t0 = await appNav('/revision')
  await noSkeleton()
  await quiet(200)
  const txt = await page.evaluate(() => document.querySelector('main')?.innerText || '')
  log('revision', {
    scanMs: t() - t0,
    longTasks: await drainLong(),
    pending: (txt.match(/待处理\s*(\d+)/) || [])[1] ?? null,
    red: (txt.match(/红\s*(\d+)/) || [])[1] ?? null,
  })
  await shot(page, 'v2-rev-' + LABEL)
}

// 8 导出
{
  await appNav('/manuscript')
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

// 9 存储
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

// 10 删书级联
if (BOOKS > 1) {
  const countsOf = async () => page.evaluate(async () => {
    const db = await new Promise((res, rej) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
    const names = [...db.objectStoreNames]
    const out = {}
    for (const n of names) {
      out[n] = await new Promise((res, rej) => {
        const tx = db.transaction(n, 'readonly')
        const c = tx.objectStore(n).count()
        c.onsuccess = () => res(c.result); c.onerror = () => rej(c.error)
      })
    }
    db.close()
    return out
  })
  const before = await countsOf()
  await appNav('/projects')
  await noSkeleton()
  await quiet(200)
  const card = page.locator('div').filter({ hasText: '并行之书5' }).last()
  await card.getByRole('button', { name: '删除', exact: true }).first().click({ timeout: 20000 }).catch((e) => R.errors.push('del-click:' + e.message.slice(0, 60)))
  await page.waitForTimeout(200)
  const confirmBtn = page.getByRole('button', { name: '确认删除', exact: true })
  if (await confirmBtn.count()) await confirmBtn.first().click().catch(() => {})
  await page.waitForTimeout(800)
  const after = await countsOf()
  log('deleteCascade', { before, after, stillVisible: (await page.locator('body').innerText()).includes('并行之书5') })
  await shot(page, 'v2-del-' + LABEL)
}

const file = path.join(OUT, 'v2-' + LABEL + '.json')
fs.writeFileSync(file, JSON.stringify(R, null, 2))
console.log('RESULT_FILE', file)
await browser.close()
