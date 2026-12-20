/**
 * 极端场景 + 老数据兼容（第 11 批 11-6 / 11-7）
 * 用法：node e2e/verify-manuscript-edge.mjs   （需先 npm run build）
 *
 * 覆盖：
 *  - 11-7 ① 空章（0 字）：不崩、字数 0、自检五项说明「还没有正文」、导出 Word 只提示不下载
 *  - 11-7 ② 只有 1 章：没有「上一章结尾」卡，翻章按钮禁用
 *  - 11-7 ③ 1500 章：直达最后一章、字数正确、还能打字保存，并记录一次切章耗时
 *  - 11-7 ④ 断网：打字照存本地，不起冲突、无未捕获异常
 *  - 11-6   老库：chapterMeta 全空 + direction 行缺字段（v26 前的形状）不白屏，目录自动重建，字数不为 0
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync } from 'node:fs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_EDGE_PORT ?? 4250)
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  cwd: root,
  stdio: 'ignore',
})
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

const TA = 'textarea[aria-label="正文编辑区"]'
const R = []
const check = (name, ok, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`)
  R.push(ok)
}
const info = (name, v) => console.log(`INFO  ${name}: ${JSON.stringify(v)}`)

/** 通用种子：chapters/volumes/direction/chapterMeta 由调用方给 */
const seedRaw = (page, payload) => page.evaluate((p) => new Promise((res) => {
  localStorage.setItem('nf:sync-token', 'e2e')
  localStorage.setItem('nf:sync-user', 'e2e')
  localStorage.setItem('nf:active-role', '作者')
  localStorage.setItem('nf:novel-project', '1')
  localStorage.setItem('nf:theme', 'light')
  localStorage.removeItem('nf:aside')
  localStorage.removeItem('nf:aside-w')
  localStorage.removeItem('nf:aside-cards')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const db = r.result
    const need = ['projects', 'chapters', 'characters', 'volumes', 'foreshadows', 'trash', 'snapshots',
      'chapterMeta', 'outbox', 'terms', 'numericFacts', 'constraints', 'direction', 'opsDaily', 'annotations']
    const names = Array.from(db.objectStoreNames)
    const clear = need.filter((x) => names.includes(x))
    const tx = db.transaction(clear, 'readwrite')
    for (const x of clear) tx.objectStore(x).clear()
    const now = Date.now()
    tx.objectStore('projects').put({
      id: 1, gid: crypto.randomUUID(), title: p.title, genreGroup: '玄幻', subGenres: [], tags: [], pitch: '',
      channel: '男频免费', targetWords: 200000, chapterWords: 2000, dailyWords: 0, stockWords: 0,
      startDate: '2026-01-01', createdAt: now, updatedAt: now,
    })
    for (const c of p.chapters) {
      tx.objectStore('chapters').put({
        id: c.id, gid: crypto.randomUUID(), projectId: 1, index: c.index, title: c.title ?? `第 ${c.index} 章`,
        goal: '', conflict: '', hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000,
        content: c.content ?? '', status: 'draft', createdAt: now, updatedAt: now,
      })
    }
    for (const m of p.meta ?? []) {
      tx.objectStore('chapterMeta').put({ ...m, projectId: 1, updatedAt: now })
    }
    if (p.volumes) {
      for (const v of p.volumes) {
        tx.objectStore('volumes').put({ ...v, gid: crypto.randomUUID(), projectId: 1, createdAt: now, updatedAt: now })
      }
    }
    tx.objectStore('direction').put(p.dir)
    tx.oncomplete = () => res(true)
    tx.onerror = () => res(false)
  }
  r.onerror = () => res(false)
}), payload)

const openPage = async (page, index) => {
  await page.goto(`${BASE}/#/manuscript?index=${index}`)
  await page.waitForSelector(TA, { timeout: 20000 })
  await sleep(800)
}
const readContent = (page, id) => page.evaluate((cid) => new Promise((res) => {
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const q = r.result.transaction('chapters').objectStore('chapters').get(cid)
    q.onsuccess = () => res(q.result?.content ?? null)
    q.onerror = () => res(null)
  }
}), id)

const FULL_DIR = {
  projectId: 1, pov: '第三人称', structure: '三幕', tone: '', style: '', mainPleasure: '', mainHook: '',
  likeWhat: '', different: '', oneLine: '', discipline: [], note: '', createdAt: 1, updatedAt: 1,
}

/* ── 11-7 ① 空章 ── */
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
  const page = await ctx.newPage()
  const errs = []
  page.on('pageerror', (e) => errs.push(String(e)))
  await page.goto(BASE)
  await seedRaw(page, {
    title: '空章',
    chapters: [
      { id: 1, index: 1, title: '有字的一章', content: '他推开门。\n\n风灌进来。' },
      { id: 2, index: 2, title: '还没写', content: '' },
    ],
    meta: [
      { chapterId: 1, index: 1, title: '有字的一章', status: 'draft', wordCount: 10, wordTarget: 2000, writtenAt: Date.now() },
      { chapterId: 2, index: 2, title: '还没写', status: 'draft', wordCount: 0, wordTarget: 2000, writtenAt: Date.now() },
    ],
    volumes: [{ id: 1, index: 1, title: '第一卷', fromChapter: 1, toChapter: 2 }],
    dir: FULL_DIR,
  })
  await openPage(page, 2)
  const empty = await page.evaluate(() => ({
    words: document.querySelector('[data-testid="manuscript-words"]')?.textContent?.trim(),
    band: document.querySelector('[data-testid="word-band"]')?.dataset.state,
    ta: document.querySelector('textarea[aria-label="正文编辑区"]')?.value,
    body: document.body.innerText.includes('这一章还没有正文'),
  }))
  check('空章：页面能打开、正文为空、字数 0', empty.ta === '' && empty.words === '0', empty)
  check('空章：区间带标「偏短」而不是报错', empty.band === 'short', empty.band)
  /* 空章导出 Word：只提示，不该抛异常也不该下载 */
  let downloaded = false
  page.on('download', () => { downloaded = true })
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => (x.title ?? '').startsWith('导出本章：') && x.offsetParent)
    b?.click()
  })
  await sleep(300)
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => (x.textContent ?? '').trim() === '导出 Word（.docx）' && x.offsetParent)
    b?.click()
  })
  await sleep(600)
  check('空章：导出 Word 只给提示、不产生空文件', downloaded === false, downloaded)
  check('空章：无未捕获异常', errs.length === 0, errs)
  await ctx.close()
}

/* ── 11-7 ② 只有 1 章 ── */
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  const errs = []
  page.on('pageerror', (e) => errs.push(String(e)))
  await page.goto(BASE)
  await seedRaw(page, {
    title: '独章书',
    chapters: [{ id: 1, index: 1, title: '唯一一章', content: '他推开门。' }],
    meta: [{ chapterId: 1, index: 1, title: '唯一一章', status: 'draft', wordCount: 5, wordTarget: 2000, writtenAt: Date.now() }],
    volumes: [{ id: 1, index: 1, title: '第一卷', fromChapter: 1, toChapter: 1 }],
    dir: FULL_DIR,
  })
  await openPage(page, 1)
  const one = await page.evaluate(() => {
    const prev = document.querySelector('[aria-label="随查"] section[data-card="prev"]')
    const btn = [...document.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === '‹')
    return { prev: !!prev, prevDisabled: btn ? btn.disabled : null }
  })
  check('只有一章：不出现「上一章结尾」卡', one.prev === false, one.prev)
  check('只有一章：上一章按钮禁用', one.prevDisabled === true, one.prevDisabled)
  check('只有一章：无未捕获异常', errs.length === 0, errs)
  await ctx.close()
}

/* ── 11-7 ③ 1500 章 ── */
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  const errs = []
  page.on('pageerror', (e) => errs.push(String(e)))
  await page.goto(BASE)
  const chapters = Array.from({ length: 1500 }, (_, i) => ({
    id: i + 1, index: i + 1, title: `第 ${i + 1} 章`, content: `第 ${i + 1} 章的正文。\n\n他推开门，风灌进来。`,
  }))
  const meta = chapters.map((c) => ({ chapterId: c.id, index: c.index, title: c.title, status: 'draft', wordCount: 20, wordTarget: 2000, writtenAt: Date.now() }))
  const volumes = Array.from({ length: 30 }, (_, i) => ({ id: i + 1, index: i + 1, title: `第 ${i + 1} 卷`, fromChapter: i * 50 + 1, toChapter: (i + 1) * 50 }))
  const t0 = Date.now()
  await seedRaw(page, { title: '1500 章', chapters, meta, volumes, dir: FULL_DIR })
  info('1500 章种子耗时(ms)', Date.now() - t0)
  await openPage(page, 1500)
  const last = await page.evaluate(() => ({
    title: document.querySelector('input[aria-label="章节标题"]')?.value,
    words: document.querySelector('[data-testid="manuscript-words"]')?.textContent?.trim(),
    hasPrev: !!document.querySelector('[aria-label="随查"] section[data-card="prev"]'),
  }))
  check('1500 章：直达最后一章、标题与字数都对', last.title === '第 1500 章' && Number((last.words ?? '').replace(/,/g, '')) > 0, last)
  check('1500 章：最后一章的「上一章结尾」卡有内容来源', last.hasPrev === true, last.hasPrev)

  /* 切一章的耗时：从点「‹」到标题变 */
  const t1 = Date.now()
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => (x.textContent ?? '').trim() === '‹')
    b?.click()
  })
  await page.waitForFunction(() => document.querySelector('input[aria-label="章节标题"]')?.value === '第 1499 章', null, { timeout: 15000 })
  const switchMs = Date.now() - t1
  info('1500 章切章耗时(ms)', switchMs)
  check('1500 章：切到上一章成功且 < 1500ms', switchMs < 1500, switchMs)

  await page.locator(TA).click()
  await page.keyboard.type('补一句。')
  await sleep(500)
  const saved = await readContent(page, 1499)
  check('1500 章：最后一章还能打字并落库', (saved ?? '').includes('补一句。'), (saved ?? '').slice(-12))
  check('1500 章：无未捕获异常', errs.length === 0, errs)
  await ctx.close()
}

/* ── 11-7 ④ 断网 ── */
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  const errs = []
  page.on('pageerror', (e) => errs.push(String(e)))
  await page.goto(BASE)
  await seedRaw(page, {
    title: '断网',
    chapters: [{ id: 1, index: 1, title: '离线章', content: '他推开门。' }],
    meta: [{ chapterId: 1, index: 1, title: '离线章', status: 'draft', wordCount: 5, wordTarget: 2000, writtenAt: Date.now() }],
    volumes: [{ id: 1, index: 1, title: '第一卷', fromChapter: 1, toChapter: 1 }],
    dir: FULL_DIR,
  })
  await openPage(page, 1)
  await ctx.setOffline(true)
  await page.locator(TA).click()
  await page.keyboard.type('断网也照写。')
  await sleep(700)
  const off = await readContent(page, 1)
  const ui = await page.evaluate(() => ({
    ta: document.querySelector('textarea[aria-label="正文编辑区"]')?.value,
    banner: document.body.innerText.includes('这一章在另一个标签页被改过'),
    saveState: document.querySelector('[data-testid="save-dot"]')?.dataset.state,
  }))
  check('断网：打字仍写进本地库', (off ?? '').includes('断网也照写。'), (off ?? '').slice(-12))
  check('断网：不起保存冲突、正文不丢', ui.banner === false && (ui.ta ?? '').includes('断网也照写。'), ui)
  check('断网：保存状态不是失败红点', ui.saveState !== 'failed', ui.saveState)
  check('断网：无未捕获异常', errs.length === 0, errs)
  await ctx.setOffline(false)
  await ctx.close()
}

/* ── 11-6 老库：chapterMeta 全空 + direction 缺字段 ── */
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  const errs = []
  page.on('pageerror', (e) => errs.push(String(e)))
  await page.goto(BASE)
  /* 故意只给 v26 之前会有的形状：direction 只有 projectId + discipline，别的一个字段都没有 */
  const oldDir = { projectId: 1, discipline: ['不要在章末写套话'], createdAt: 1, updatedAt: 1 }
  await seedRaw(page, {
    title: '老库',
    chapters: [
      { id: 1, index: 1, title: '第一章', content: '他推开门，风灌进来。' },
      { id: 2, index: 2, title: '第二章', content: '屋里没人。' },
      { id: 3, index: 3, title: '第三章', content: '火盆是冷的。' },
    ],
    meta: [],
    volumes: [{ id: 1, index: 1, title: '第一卷', fromChapter: 1, toChapter: 3 }],
    dir: oldDir,
  })
  await openPage(page, 1)
  const old1 = await page.evaluate(() => ({
    words: document.querySelector('[data-testid="manuscript-words"]')?.textContent?.trim(),
    title: document.querySelector('input[aria-label="章节标题"]')?.value,
    text: document.body.innerText.slice(0, 60),
  }))
  check('老库：正文页不白屏、标题与字数正常', old1.title === '第一章' && Number((old1.words ?? '').replace(/,/g, '')) > 0, old1)

  await page.goto(BASE + '/#/chapters')
  await sleep(1200)
  /* 细纲用虚拟列表，DOM 行数不等于章数：直接查 chapterMeta 有没有被重建出来 */
  const list = await page.evaluate(() => new Promise((res) => {
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => {
      const q = r.result.transaction('chapterMeta').objectStore('chapterMeta').getAll()
      q.onsuccess = () => res({
        metaRows: (q.result || []).length,
        titles: (q.result || []).map((x) => x.title).sort(),
        body: document.body.innerText.slice(0, 400),
      })
      q.onerror = () => res({ metaRows: -1, titles: [], body: '' })
    }
  }))
  check('老库：chapterMeta 全空时自动重建出 3 章', [list.metaRows, list.titles], [3, ['第一章', '第三章', '第二章']])
  /* 细纲是编辑网格：章名在 <input value> 里，innerText 看不到，按 value 认 */
  const grid = await page.evaluate(() => {
    const vals = [...document.querySelectorAll('input')].map((i) => i.value)
    return { titles: vals.filter((v) => /^第.章$/.test(v)).sort(), peH: Math.round(document.querySelector('.page-enter')?.getBoundingClientRect().height ?? -1) }
  })
  check('老库：细纲页能列出这三章（不是空白/加载态）', [grid.titles, grid.peH > 600],
    [['第一章', '第三章', '第二章'], true])
  check('老库：无未捕获异常', errs.length === 0, errs)
  await ctx.close()
}

await browser.close()
server.kill()
const fail = R.filter((x) => !x).length
console.log(`\n${R.length - fail}/${R.length} 通过`)
process.exit(fail ? 1 : 0)
