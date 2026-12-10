/**
 * 独立审查 v3：真实浏览器 UI 压测（Playwright + Chromium）。
 * 前置：vite preview 已在 4173 起好。应用需要登录态，脚本用假令牌过门禁，
 * 并 abort 所有云端请求（离线场景）。数据直接写 IndexedDB（表结构与应用一致）。
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'

const BASE = process.env.NF_BASE || 'http://localhost:4173'
const SHOTS = 'tools/audit/audit-v3/shots'
mkdirSync(SHOTS, { recursive: true })
const result = { at: new Date().toISOString(), base: BASE, runs: {} }

/* 这段在页面里跑：不能带 TS 语法 */
async function seedInPage(list) {
  const t0 = performance.now()
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
  const tx = db.transaction(['projects', 'chapters', 'characters', 'volumes', 'relations', 'foreshadows', 'terms', 'opsDaily', 'retention'], 'readwrite')
  const now = Date.now()
  const S = ['他抬起手，那口破钟忽然响了一声。', '风从门缝里灌进来，没有人再说话。', '少年转身，看向远处的山门。', '掌门沉默片刻，把玉简放在案上。', '雷云压下来，石阶上全是水。']
  let s = 4242
  const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff }
  const pick = (a) => a[Math.floor(rnd() * a.length)]
  const mk = (words) => {
    const out = []
    let n = 0
    while (n < words) { const l = pick(S); out.push(l); n += l.length; if (out.length % 6 === 0) out.push('\n') }
    return out.join('')
  }
  for (const b of list) {
    tx.objectStore('projects').put({
      id: b.id, gid: crypto.randomUUID(), title: b.title, genreGroup: '玄幻', subGenres: ['东方玄幻'], tags: ['升级', '系统', '群像'],
      topicLine: '废柴靠一口破钟翻身', pitch: '落魄少年靠一口破钟翻身', channel: '男频',
      targetWords: b.chapters * b.words, chapterWords: b.words, dailyWords: 6000, stockWords: 0,
      startDate: '2026-01-01', verdict: 'doing', restDays: 1, createdAt: now, updatedAt: now,
    })
    const cids = []
    for (let i = 0; i < 30; i++) {
      const id = b.id * 1000 + i
      cids.push(id)
      tx.objectStore('characters').put({
        id, gid: crypto.randomUUID(), projectId: b.id, name: `人物${i + 1}`, aliases: i % 5 === 0 ? [`老${i}`] : [],
        role: pick(['主角', '对手', '导师', '同伴']), want: '活下去', obstacle: '天赋不够', relationCurve: '先敌后友',
        firstChapter: i + 1, createdAt: now, updatedAt: now,
      })
    }
    for (let i = 0; i < 60; i++) {
      tx.objectStore('relations').put({
        id: b.id * 10000 + i, gid: crypto.randomUUID(), projectId: b.id, fromId: cids[i % 30], toId: cids[(i * 7 + 3) % 30],
        type: pick(['师徒', '宿敌', '血亲']), sinceChapter: i + 1, note: '', createdAt: now, updatedAt: now,
      })
    }
    for (let i = 0; i < 50; i++) {
      tx.objectStore('foreshadows').put({
        id: b.id * 1000 + i, gid: crypto.randomUUID(), projectId: b.id, plantChapter: i + 1, content: `伏笔${i + 1}：破钟的秘密`,
        planChapter: 60 + i * 7, resolved: i % 6 === 0, note: '', createdAt: now, updatedAt: now,
      })
    }
    for (let i = 0; i < 80; i++) {
      tx.objectStore('terms').put({
        id: b.id * 1000 + i, gid: crypto.randomUUID(), projectId: b.id, name: `名词${i + 1}`, type: '功法',
        definition: '设定说明', firstChapter: i + 1, createdAt: now, updatedAt: now,
      })
    }
    const vCount = b.chapters >= 1000 ? 5 : 3
    for (let v = 0; v < vCount; v++) {
      tx.objectStore('volumes').put({
        id: b.id * 10 + v, gid: crypto.randomUUID(), projectId: b.id, index: v + 1, title: `第${v + 1}卷`, goal: '目标',
        conflict: '冲突', climax: '高潮', hook: '钩子', fromChapter: Math.floor((b.chapters / vCount) * v) + 1,
        toChapter: Math.floor((b.chapters / vCount) * (v + 1)), createdAt: now, updatedAt: now,
      })
    }
    for (let i = 1; i <= b.chapters; i++) {
      tx.objectStore('chapters').put({
        id: b.id * 10000 + i, gid: crypto.randomUUID(), projectId: b.id, index: i, title: `第${i}章 试炼`, goal: `第${i}章目标`,
        conflict: i % 7 === 0 ? '' : '与对手冲突', hookType: i % 5 === 0 ? '' : pick(['悬念', '反转', '危机']),
        pleasureType: i % 3 === 0 ? '' : pick(['打脸', '升级', '获得']),
        characterIds: i % 4 === 0 ? [] : [cids[i % 30]],
        wordTarget: b.words, content: mk(i === b.longAt ? 10000 : b.words),
        status: i % 10 === 0 ? 'draft' : 'done', storyDay: i, writtenAt: now, createdAt: now, updatedAt: now,
      })
    }
    for (let d = 0; d < 180; d++) {
      tx.objectStore('opsDaily').put({
        id: b.id * 1000 + d, gid: crypto.randomUUID(), projectId: b.id,
        date: `2026-${String(1 + Math.floor(d / 30)).padStart(2, '0')}-${String((d % 30) + 1).padStart(2, '0')}`,
        words: 4000 + d, reads: 1000 + d, favorites: 20, income: 100, note: '', createdAt: now, updatedAt: now,
      })
    }
    for (let i = 0; i < 2000; i++) {
      tx.objectStore('retention').put({
        id: b.id * 10000 + i, gid: crypto.randomUUID(), projectId: b.id, chapterNo: i + 1,
        reads: 3000 - (i % 50) * 20, note: '', createdAt: now, updatedAt: now,
      })
    }
  }
  await new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error) })
  db.close()
  return { ms: performance.now() - t0 }
}

async function openApp(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  await page.addInitScript(() => {
    localStorage.setItem('nf:sync-token', 'audit-fake-token')
    localStorage.setItem('nf:sync-user', 'audit')
    localStorage.setItem('nf:linked-gids', 'audit|')
  })
  await page.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
  return { ctx, page }
}

async function readChapterLen(page, projectId, index) {
  return page.evaluate(async ([pid, idx]) => {
    const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
    const rows = await new Promise((res) => {
      const out = []
      const req = db.transaction('chapters').objectStore('chapters').index('projectId').openCursor(IDBKeyRange.only(pid))
      req.onsuccess = (e) => {
        const c = e.target.result
        if (c) { out.push(c.value); c.continue() } else res(out)
      }
    })
    db.close()
    return (rows.find((r) => r.index === idx) || {}).content ? rows.find((r) => r.index === idx).content.length : 0
  }, [projectId, index])
}

async function run(label, books) {
  const browser = await chromium.launch({ headless: true, executablePath: 'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe' })
  const { ctx, page } = await openApp(browser)

  await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(900)
  const seed = await page.evaluate(seedInPage, books)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForSelector('article', { timeout: 20000 })
  await page.waitForTimeout(400)
  const coldStart = Date.now()
  await page.locator('article').first().getByText('总览').click()
  await page.waitForFunction(() => document.body.innerText.includes('创作总览'), null, { timeout: 40000 })
  const coldMs = Date.now() - coldStart
  await page.waitForTimeout(800)
  await page.screenshot({ path: `${SHOTS}/${label}-overview.png` })
  const metrics = { seedMs: Math.round(seed.ms), coldStartOverviewMs: coldMs }

  await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(400)
  const t1 = Date.now()
  await page.locator('article').first().getByText('总览').click()
  await page.waitForFunction(() => document.body.innerText.includes('创作总览'), null, { timeout: 20000 })
  metrics.overviewWarmMs = Date.now() - t1

  if (books.length > 1) {
    await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('article', { timeout: 15000 })
    await page.waitForTimeout(300)
    const beforeHeader = await page.locator('header').first().innerText()
    const t2 = Date.now()
    await page.locator('article').nth(1).getByText('总览').click()
    let switched = true
    try {
      await page.waitForFunction((prev) => {
        const h = document.querySelector('header')
        return h && h.innerText !== prev
      }, beforeHeader, { timeout: 30000 })
    } catch { switched = false }
    metrics.switchBookMs = switched ? Date.now() - t2 : -1
    metrics.headerAfterSwitch = (await page.locator('header').first().innerText()).replace(/\n/g, ' | ')
    await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('article', { timeout: 15000 })
    await page.locator('article').filter({ hasText: books[0].title }).getByText('总览').click()
    await page.waitForTimeout(600)
    metrics.backToBook1 = (await page.locator('header').first().innerText()).replace(/\n/g, ' | ')
  }

  // Ctrl+K：按键 → 面板出现 → 输入 → 结果条数
  const tk = Date.now()
  await page.keyboard.press('Control+k')
  await page.waitForFunction(() => !!document.querySelector('input[placeholder]'), null, { timeout: 8000 }).catch(() => null)
  metrics.paletteOpenMs = Date.now() - tk
  await page.keyboard.type(String(books[0].chapters - 1), { delay: 30 })
  await page.waitForTimeout(150)
  const paletteInfo = await page.evaluate((n) => {
    const txt = document.body.innerText
    return { hasHit: txt.includes(`第 ${n} 章`) || txt.includes(`第${n}章`) }
  }, books[0].chapters - 1)
  metrics.paletteHit1999 = paletteInfo.hasHit
  await page.screenshot({ path: `${SHOTS}/${label}-palette.png` })
  await page.keyboard.press('Escape')

  // 细纲滚动帧率
  await page.goto(`${BASE}/#/chapters`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(900)
  await page.screenshot({ path: `${SHOTS}/${label}-plan.png` })
  const scrollRes = await page.evaluate(async () => {
    let el = null
    let best = -1
    for (const n of document.querySelectorAll('*')) {
      if (n.scrollHeight > n.clientHeight + 300 && n.clientHeight > 320 && n.clientHeight < 900) {
        if (n.scrollHeight > best) { best = n.scrollHeight; el = n }
      }
    }
    if (!el) return { fps: 0, frames: 0, p95: 0, note: 'no scroll container' }
    const deltas = []
    let last = performance.now()
    let raf = 0
    const stop = performance.now() + 2000
    const tick = () => { const t = performance.now(); deltas.push(t - last); last = t; if (t < stop) raf = requestAnimationFrame(tick) }
    raf = requestAnimationFrame(tick)
    let y = 0
    while (performance.now() < stop) {
      el.scrollTop = y
      y += 80
      await new Promise((r) => setTimeout(r, 16))
    }
    cancelAnimationFrame(raf)
    const sorted = deltas.slice(1).sort((a, b) => a - b)
    const avg = deltas.slice(1).reduce((a, b) => a + b, 0) / Math.max(1, deltas.length - 1)
    return { fps: +(1000 / avg).toFixed(1), frames: deltas.length, p95: +(sorted[Math.floor(sorted.length * 0.95)] || 0).toFixed(1), scrollHeight: el.scrollHeight }
  })
  metrics.planScroll = scrollRes

  // 正文：翻章 + 自动保存 + 打字帧间隔
  const mid = Math.floor(books[0].chapters / 2)
  await page.goto(`${BASE}/#/manuscript?index=${mid}`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('textarea', { timeout: 25000 })
  await page.waitForTimeout(700)
  await page.screenshot({ path: `${SHOTS}/${label}-manuscript.png` })
  await page.locator('textarea').first().click()
  const t4 = Date.now()
  await page.locator('button[aria-label="下一章"]').click()
  await page.waitForFunction((n) => document.body.innerText.includes(`第 ${n + 1} 章`), mid, { timeout: 10000 })
  metrics.nextChapterMs = Date.now() - t4
  await page.waitForTimeout(500)

  await page.locator('textarea').first().click()
  await page.evaluate(() => {
    const w = window
    w.__frames = []
    let last = performance.now()
    const tick = () => { const t = performance.now(); w.__frames.push(t - last); last = t; requestAnimationFrame(tick) }
    requestAnimationFrame(tick)
  })
  const beforeLen = await readChapterLen(page, 1, mid + 1)
  const typeStart = Date.now()
  await page.keyboard.type('审查测试写入内容。', { delay: 25 })
  const typeEnd = Date.now()
  const frames = await page.evaluate(() => window.__frames.slice(1))
  let landedAt = 0
  for (let i = 0; i < 300; i++) {
    const len = await readChapterLen(page, 1, mid + 1)
    if (len > beforeLen) { landedAt = Date.now(); break }
    await page.waitForTimeout(10)
  }
  metrics.autosave = { typeMs: typeEnd - typeStart, landAfterLastKeyMs: landedAt ? landedAt - typeEnd : -1, before: beforeLen, after: await readChapterLen(page, 1, mid + 1) }
  const sortedF = frames.sort((a, b) => a - b)
  metrics.typing = {
    frames: frames.length,
    maxGapMs: +Math.max(...frames).toFixed(1),
    p95GapMs: +(sortedF[Math.floor(sortedF.length * 0.95)] || 0).toFixed(1),
    longFrames: frames.filter((f) => f > 50).length,
  }

  metrics.storage = await page.evaluate(async () => {
    const est = await navigator.storage.estimate()
    const m = performance.memory
    return {
      usageMB: est.usage ? +(est.usage / 1048576).toFixed(1) : null,
      quotaMB: est.quota ? +(est.quota / 1048576).toFixed(0) : null,
      heapUsedMB: m ? +(m.usedJSHeapSize / 1048576).toFixed(1) : null,
      heapLimitMB: m ? +(m.jsHeapSizeLimit / 1048576).toFixed(0) : null,
    }
  })

  result.runs[label] = metrics
  writeFileSync('tools/audit/audit-v3/results-ui.json', JSON.stringify(result, null, 2))
  await ctx.close()
  await browser.close()
}

await run('2000章', [{ id: 1, title: '审查-2000章', chapters: 2000, words: 2000, longAt: 1000 }])
console.log('done 2000章')
await run('5x500', [
  { id: 1, title: '审查-书1-500章', chapters: 500, words: 2000 },
  { id: 2, title: '审查-书2-500章', chapters: 500, words: 2000 },
  { id: 3, title: '审查-书3-500章', chapters: 500, words: 2000 },
  { id: 4, title: '审查-书4-500章', chapters: 500, words: 2000 },
  { id: 5, title: '审查-书5-500章', chapters: 500, words: 2000 },
])
console.log('done 5x500')
console.log('@@END@@')










