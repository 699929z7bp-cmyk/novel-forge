/**
 * 正文底纹回归：批注底纹、命中高亮、行对齐、身份口径、滚动跟随
 * 批次 D 起没有「标记」三档开关：批注底纹按身份（作者不铺、编辑/审阅铺），
 * 查找命中与朗读位置任何时候都画。
 * 用法：node e2e/verify-manuscript-marks.mjs   （需先 npm run build）
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync } from 'node:fs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_MARK_PORT ?? 4241)
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
process.on('exit', () => { if (!server.killed) server.kill() })
let up = false
for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE)).ok) { up = true; break } } catch {} await sleep(250) }
if (!up) { console.error('preview 没起来'); process.exit(1) }

const { chromium } = await import('playwright')
const pdir = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
const exe = process.env.NF_CHROMIUM || (existsSync(pdir)
  ? readdirSync(pdir).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => b.split('-')[1] - a.split('-')[1])
      .map((d) => path.join(pdir, d, 'chrome-win64', 'chrome.exe')).find(existsSync)
  : null)
const browser = await chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) })

const PARA = '　　他推开窗，雪落在青石阶上，一层一层，很快就把脚印盖住了。檐下的风铃响了两声，像有人在很远的地方喊他的名字。'
const TEXT = Array.from({ length: 14 }, (_, i) => `${PARA}第${i + 1}段。`).join('\n\n')

// 两条批注：一条锚点在位，一条已漂移（anchor 与区间原文对不上）
const A1 = { at: 3, len: 6, anchor: TEXT.slice(3, 9), body: '这里节奏太快' }
const A2 = { at: 200, len: 8, anchor: '这段话早就被改掉了', body: '这句可以删' }

const seed = (page) => page.evaluate((cfg) => new Promise((res) => {
  const { text, a1, a2 } = cfg
  localStorage.setItem('nf:sync-token', 'e2e')
  localStorage.setItem('nf:sync-user', 'e2e')
  localStorage.setItem('nf:active-role', '作者')
  localStorage.setItem('nf:novel-project', '1')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const db = r.result
    const now = Date.now()
    const names = Array.from(db.objectStoreNames)
    const need = ['projects', 'chapters', 'characters', 'volumes', 'foreshadows', 'trash', 'snapshots', 'chapterMeta', 'outbox', 'annotations']
    const clear = need.filter((x) => names.includes(x))
    const tx = db.transaction(clear, 'readwrite')
    for (const x of clear) tx.objectStore(x).clear()
    tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '底纹回归', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '', channel: '男频免费', chapterWords: 2500, createdAt: now, updatedAt: now })
    tx.objectStore('chapters').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第一章 雪夜', goal: '', conflict: '', hookType: '', pleasureType: '', characterIds: [], wordTarget: 2500, content: text, status: 'draft', createdAt: now, updatedAt: now })
    tx.objectStore('annotations').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, chapterNo: 1, start: a1.at, end: a1.at + a1.len, anchor: a1.anchor, body: a1.body, author: '编辑甲', role: '编辑', status: 'open', createdAt: now, updatedAt: now })
    tx.objectStore('annotations').put({ id: 2, gid: crypto.randomUUID(), projectId: 1, chapterNo: 1, start: a2.at, end: a2.at + a2.len, anchor: a2.anchor, body: a2.body, author: '编辑乙', role: '编辑', status: 'open', createdAt: now, updatedAt: now })
    tx.oncomplete = () => res(true)
    tx.onerror = () => res(false)
  }
  r.onerror = () => res(false)
}), { text: TEXT, a1: A1, a2: A2 })

const R = []
const check = (name, ok, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`)
  R.push(ok)
}

const probe = (page) => page.evaluate(() => {
  const ta = document.querySelector('#manuscript-body')
  const layer = document.querySelector('[data-testid="manuscript-marks"]')
  const marks = [...document.querySelectorAll('[data-mark]')].map((el) => ({
    tone: el.getAttribute('data-mark'),
    text: el.textContent,
    rects: el.getClientRects().length,
  }))
  return {
    taLen: ta?.value.length ?? 0,
    layerLen: layer?.textContent?.length ?? 0,
    same: (layer?.textContent ?? null) === (ta?.value ?? null),
    taH: ta?.scrollHeight ?? 0,
    layerH: layer?.scrollHeight ?? 0,
    layerW: Math.round(layer?.getBoundingClientRect().width ?? 0),
    taClientW: ta?.clientWidth ?? 0,
    transform: layer ? getComputedStyle(layer).transform : null,
    taScrollTop: ta?.scrollTop ?? 0,
    marks,
  }
})

const openPage = async (page, role) => {
  await page.evaluate((r) => localStorage.setItem('nf:active-role', r), role)
  await page.goto(BASE + '/#/manuscript?index=1&t=' + Date.now())
  await page.waitForSelector('#manuscript-body', { timeout: 20000 })
  await sleep(900)
}

// ── 场景 1：常开，两条批注（一条漂移），行对齐 + 文本一致 ──
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  const errs = []
  page.on('pageerror', (e) => errs.push(String(e)))
  await page.goto(BASE)
  await seed(page)
  await openPage(page, '编辑')

  const a = await probe(page)
  console.log('INFO  编辑身份:', JSON.stringify({ ...a, marks: a.marks.map((m) => [m.tone, m.text]) }))
  check('底纹层渲染出来了', a.layerLen > 0, a.layerLen)
  check('底纹层文本与正文完全一致', a.same === true, { taLen: a.taLen, layerLen: a.layerLen })
  check('底纹层高度与正文一致（行对齐）', Math.abs(a.layerH - a.taH) < 6, { taH: a.taH, layerH: a.layerH })
  check('底纹层宽度等于正文内容宽', a.layerW === a.taClientW, { layerW: a.layerW, taClientW: a.taClientW })
  const anns = a.marks.filter((m) => m.tone === 'ann')
  const drifts = a.marks.filter((m) => m.tone === 'ann-drift')
  check('在位批注画实底纹', anns.length === 1, anns.map((m) => m.text))
  check('在位批注底纹文字对得上', anns[0]?.text === TEXT.slice(A1.at, A1.at + A1.len), anns[0]?.text)
  check('漂移批注画虚线底纹', drifts.length === 1, drifts.map((m) => m.text))
  check('漂移批注底纹取当前原文', drifts[0]?.text === TEXT.slice(A2.at, A2.at + A2.len), drifts[0]?.text)

  // 滚动跟随：直接改 scrollTop，底纹层应同步平移
  await page.evaluate(() => { const ta = document.querySelector('#manuscript-body'); ta.scrollTop = 400 })
  await sleep(300)
  const b = await probe(page)
  check('滚动后底纹层跟着平移', b.taScrollTop > 0 && (b.transform ?? '').includes('-'), { scrollTop: b.taScrollTop, transform: b.transform })

  // 查找：命中词落一条持久高亮
  await page.locator('#manuscript-body').click()
  await page.keyboard.press('Control+f')
  await sleep(200)
  await page.locator('#nf-find').fill('风铃')
  await sleep(500)
  const c = await probe(page)
  const finds = c.marks.filter((m) => m.tone === 'find')
  check('查找到的词落一条底纹', finds.length === 1 && finds[0].text === '风铃', finds.map((m) => m.text))

  // 点别处：高亮不消失
  await page.locator('#manuscript-body').click({ position: { x: 20, y: 20 } })
  await sleep(400)
  const d = await probe(page)
  check('点别处高亮仍在（不是靠选区）', d.marks.filter((m) => m.tone === 'find').length === 1)

  // 打字后仍然对齐
  await page.keyboard.type('新字', { delay: 30 })
  await sleep(1200)
  const e2 = await probe(page)
  check('打字后底纹层文本仍与正文一致', e2.same === true, { taLen: e2.taLen, layerLen: e2.layerLen })
  check('打字后底纹层高度仍一致', Math.abs(e2.layerH - e2.taH) < 6, { taH: e2.taH, layerH: e2.layerH })
  check('全程无页面异常', errs.length === 0, errs)
  await ctx.close()
}

// ── 场景 2：作者身份 → 批注底纹不铺，查找命中照样画 ──
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 } })
  const page = await ctx.newPage()
  await page.goto(BASE)
  await seed(page)
  await openPage(page, '作者')
  const a = await probe(page)
  check('作者身份：两条批注不铺底纹（自己写的时候纸面要干净）', a.layerLen === 0 && a.marks.length === 0, { layerLen: a.layerLen, marks: a.marks.length })

  /* 批次 D 修的老毛病：原来三档开关把查找命中一起关掉，默认「仅审阅」下作者按 Ctrl+F 看不到命中 */
  await page.locator('#manuscript-body').click()
  await page.keyboard.press('Control+f')
  await sleep(200)
  await page.locator('#nf-find').fill('风铃')
  await sleep(500)
  const b = await probe(page)
  check('作者身份：查找命中仍然画出来', b.marks.filter((m) => m.tone === 'find').length === 1, b.marks.map((m) => m.tone))
  await ctx.close()
}

/* ── 场景 3：30 条批注压身，打字不能因为底纹层慢下来 ──
   底纹用防抖后的文本重渲（300ms 一次），滚动用 transform 不走 state；
   这里量「有底纹 vs 无底纹」打 30 个字的总耗时差，差值失控就说明渲染路径写错了。 */
{
  const run = async (role) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await ctx.newPage()
    await page.goto(BASE)
    await seed(page)
    // 再塞 28 条批注，凑够 30
    await page.evaluate(() => new Promise((res) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => {
        const db = r.result
        const tx = db.transaction(['annotations'], 'readwrite')
        const st = tx.objectStore('annotations')
        const now = Date.now()
        for (let i = 3; i <= 30; i++) {
          const at = 20 + i * 25
          st.put({ id: i, gid: crypto.randomUUID(), projectId: 1, chapterNo: 1, start: at, end: at + 5, anchor: '', body: '批注' + i, author: '编辑', role: '编辑', status: 'open', createdAt: now, updatedAt: now })
        }
        tx.oncomplete = () => res(true)
        tx.onerror = () => res(false)
      }
    }))
    await openPage(page, role)
    const n = await page.evaluate(() => document.querySelectorAll('[data-mark]').length)
    await page.locator('#manuscript-body').click()
    await page.keyboard.press('Control+End')
    const t = Date.now()
    await page.keyboard.type('一二三四五六七八九十'.repeat(3), { delay: 20 })
    const ms = Date.now() - t
    await sleep(800)
    await ctx.close()
    return { ms, n }
  }
  const off = await run('作者')
  const on = await run('编辑')
  console.log('INFO  打字 30 字: 无底纹 ' + JSON.stringify(off) + ' / 30 条批注 ' + JSON.stringify(on))
  check('30 条批注都画出来了', on.n >= 28, on.n)
  check('有底纹不比无底纹慢 1.5 秒以上', on.ms - off.ms < 1500, { off: off.ms, on: on.ms })
  check('有底纹时 30 字仍在 6 秒内打完', on.ms < 6000, on.ms)
}

await browser.close()
server.kill()
const ok = R.every(Boolean)
console.log(`\n${R.filter(Boolean).length}/${R.length} PASS`)
process.exit(ok ? 0 : 1)
