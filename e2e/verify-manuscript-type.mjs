/**
 * 排版三件与随查重排回归（第 9 批 9-1 / 9-2 / 9-3 / 9-4 / 9-5）
 * 用法：node e2e/verify-manuscript-type.mjs   （需先 npm run build）
 *
 * 覆盖：
 *  - 9-1 字体：浅色默认宋、深色默认黑、深色下选宋真的变宋、楷体可选、选择落盘
 *  - 9-2 纸色：只改正文这一列，全站与别的页不动
 *  - 9-3 段距：预览就是导出后长什么样（三档逐字比对），选择落盘
 *  - 9-4 随查：卡片顺序、默认收起「写作纪律」、展开后 body 出现、折叠态落盘、
 *             900px 高一屏能看到细纲+写到的人+本章伏笔
 *  - 9-5 统计一屏可见：1440×900 与 1366×768 两种窗口下，章标题/字数/目标/保存状态都在视口内
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync } from 'node:fs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_TYPE_PORT ?? 4246)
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

const LONG = Array.from({ length: 10 }, () => '他推开窗，雪落在青石阶上，一层一层，很快就把脚印盖住了。').join('\n\n')

/** 种数据：一章有正文与细纲，一条人物（正文里点了名）、一条本章伏笔、一条方向纪律 */
const seed = (page, text, theme, prefs) => page.evaluate(([t, th, pr]) => new Promise((res) => {
  localStorage.setItem('nf:sync-token', 'e2e')
  localStorage.setItem('nf:sync-user', 'e2e')
  localStorage.setItem('nf:active-role', '作者')
  localStorage.setItem('nf:novel-project', '1')
  localStorage.setItem('nf:theme', th)
  localStorage.removeItem('nf:aside')
  localStorage.removeItem('nf:aside-w')
  localStorage.removeItem('nf:typeface')
  localStorage.removeItem('nf:sheet')
  localStorage.removeItem('nf:paragap')
  localStorage.removeItem('nf:aside-cards')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  for (const [k, v] of Object.entries(pr ?? {})) localStorage.setItem(k, v)
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const db = r.result
    const now = Date.now()
    const names = Array.from(db.objectStoreNames)
    const need = ['projects', 'chapters', 'characters', 'volumes', 'foreshadows', 'trash', 'snapshots', 'chapterMeta', 'outbox', 'terms', 'numericFacts', 'constraints', 'direction']
    const clear = need.filter((x) => names.includes(x))
    const tx = db.transaction(clear, 'readwrite')
    for (const x of clear) tx.objectStore(x).clear()
    tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '排版回归', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '', channel: '男频免费', chapterWords: 2000, createdAt: now, updatedAt: now })
    tx.objectStore('volumes').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第一卷', fromChapter: 1, toChapter: 2, createdAt: now, updatedAt: now })
    tx.objectStore('chapters').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '雪夜归人', goal: '把门推开就见到人', conflict: '屋里没人', hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, content: t, status: 'draft', createdAt: now, updatedAt: now })
    tx.objectStore('characters').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, name: '沈砚', role: '主角', want: '找到父亲', obstacle: '雪太大', createdAt: now, updatedAt: now })
    tx.objectStore('foreshadows').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, content: '窗下的旧锁', plantChapter: 1, planChapter: 1, resolved: false, createdAt: now, updatedAt: now })
    tx.objectStore('direction').put({ projectId: 1, pov: '', structure: '', tone: '', style: '', mainPleasure: '', mainHook: '', likeWhat: '', different: '', oneLine: '', discipline: ['不要在章末写套话'], note: '', createdAt: now, updatedAt: now })
    tx.oncomplete = () => res(true)
    tx.onerror = () => res(false)
  }
  r.onerror = () => res(false)
}), [text, theme, prefs])

const R = []
const check = (name, ok, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`)
  R.push(ok)
}

async function fresh({ w = 1440, h = 900, theme = 'light', prefs = {} } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  await page.goto(BASE)
  await seed(page, LONG, theme, prefs)
  await page.goto(BASE + '/#/manuscript?index=1')
  await page.waitForSelector('textarea[aria-label="正文编辑区"]', { timeout: 20000 })
  await sleep(800)
  return { ctx, page }
}
/** 面板要开着才能点档位；已经开着就别再点一下把它关掉 */
const openType = async (page) => {
  const open = await page.evaluate(() => !!document.querySelector('[data-testid="nf-gap-preview"]'))
  if (!open) {
    await page.locator('button', { hasText: 'Aa' }).first().click()
    await sleep(250)
  }
}
const fontOf = (page, sel) => page.evaluate((s) => {
  const el = document.querySelector(s)
  return el ? getComputedStyle(el).fontFamily : ''
}, sel)
const TA = 'textarea[aria-label="正文编辑区"]'

/* ── 9-1 字体 ── */
{
  const { ctx, page } = await fresh()
  const f = await fontOf(page, TA)
  check('9-1 浅色默认走宋体（auto → serif）', /Songti|SimSun|serif/.test(f), f)

  await ctx.close()
}
{
  /* 底纹层只在真有标记时才存在：用查找命中一条让它出现，再比字体 —— 两层不一致就会整体错位 */
  const { ctx, page } = await fresh({ prefs: { 'nf:marks': 'on' } })
  await page.keyboard.press('Control+f')
  await sleep(250)
  await page.fill('#nf-find', '雪落')
  await sleep(500)
  const ta = await fontOf(page, TA)
  const layer = await fontOf(page, '[data-testid="manuscript-marks"]')
  check('9-1 底纹层与正文同一套字体（否则底纹整体错位）', layer !== '' && layer === ta, { ta, layer })
  await ctx.close()
}
{
  const { ctx, page } = await fresh({ theme: 'dark' })
  const f = await fontOf(page, TA)
  check('9-1 深色默认走黑体（auto → sans）', /PingFang|YaHei|sans-serif/.test(f), f)
  await openType(page)
  await page.getByRole('button', { name: '宋', exact: true }).click()
  await sleep(350)
  const f2 = await fontOf(page, TA)
  check('9-1 深色下选「宋」真的变宋体（不再被主题强制）', /Songti|SimSun/.test(f2), f2)
  check('9-1 选择落盘 nf:typeface=serif', (await page.evaluate(() => localStorage.getItem('nf:typeface'))) === 'serif')
  await page.reload()
  await page.waitForSelector(TA, { timeout: 20000 })
  await sleep(800)
  const f3 = await fontOf(page, TA)
  check('9-1 重开还是宋体', /Songti|SimSun/.test(f3), f3)

  await openType(page)
  await page.getByRole('button', { name: '楷', exact: true }).click()
  await sleep(350)
  const f4 = await fontOf(page, TA)
  check('9-1 楷体可选且生效', /Kaiti|STKaiti/.test(f4), f4)

  await openType(page)
  await page.getByRole('button', { name: '默认', exact: true }).click()
  await sleep(350)
  const f5 = await fontOf(page, TA)
  check('9-1 点回「默认」重新跟随主题（深色 → 黑）', /PingFang|YaHei/.test(f5), f5)
  await ctx.close()
}

/* ── 9-2 纸色 ── */
{
  const { ctx, page } = await fresh()
  const bg0 = await page.evaluate(() => {
    const el = document.querySelector('[aria-label="随查"]')?.parentElement
    const sheet = [...document.querySelectorAll('div')].find((d) => d.className.includes('paper-sheet'))
    return { sheet: sheet ? getComputedStyle(sheet).backgroundColor : 'none', body: getComputedStyle(document.body).backgroundColor }
  })
  check('9-2 默认不留底色（透明）', bg0.sheet === 'rgba(0, 0, 0, 0)', bg0)
  await openType(page)
  await page.getByRole('button', { name: '米黄', exact: true }).click()
  await sleep(300)
  const bg1 = await page.evaluate(() => {
    const sheet = document.querySelector('[data-sheet="cream"]')
    return { bg: sheet ? getComputedStyle(sheet).backgroundColor : 'none', body: getComputedStyle(document.body).backgroundColor }
  })
  check('9-2 米黄生效', bg1.bg === 'rgb(251, 244, 227)', bg1)
  check('9-2 全站底色没被波及', bg1.body === bg0.body, { before: bg0.body, after: bg1.body })
  await page.goto(BASE + '/#/chapters')
  await sleep(700)
  const other = await page.evaluate(() => document.querySelectorAll('[data-sheet]').length)
  check('9-2 别的页面没有纸色容器（只作用于正文）', other === 0, { count: other })
  await ctx.close()
}

/* ── 9-3 段距 ── */
{
  const { ctx, page } = await fresh()
  const read = () => page.evaluate(() => document.querySelector('[data-testid="nf-gap-preview"]')?.textContent ?? '')
  await openType(page)
  const p0 = await read()
  check('9-3 默认「空一行」：预览段间是空行', p0 === '他把门推开。\n\n风灌进来。\n\n没人应声。', p0)
  await page.getByRole('button', { name: '只换行', exact: true }).click()
  await sleep(200)
  const p1 = await read()
  check('9-3 「只换行」：段间不空行', p1 === '他把门推开。\n风灌进来。\n没人应声。', p1)
  await page.getByRole('button', { name: '缩两字', exact: true }).click()
  await sleep(200)
  const p2 = await read()
  check('9-3 「缩两字」：每段两个全角空格、段间不空行',
    p2 === '\u3000\u3000他把门推开。\n\u3000\u3000风灌进来。\n\u3000\u3000没人应声。', p2)
  check('9-3 选择落盘 nf:paragap=indent', (await page.evaluate(() => localStorage.getItem('nf:paragap'))) === 'indent')
  /* 编辑器里的正文一个字都不许被段距改掉：这档只管导出 */
  const body = await page.evaluate(() => document.querySelector('textarea[aria-label="正文编辑区"]').value)
  check('9-3 段距不动正文本身（只管导出与复制）', !body.includes('\u3000'), body.slice(0, 20))
  await ctx.close()
}

/* ── 9-4 随查重排与折叠 ── */
{
  const { ctx, page } = await fresh()
  const cards = await page.evaluate(() => [...document.querySelectorAll('[aria-label="随查"] section[data-card]')].map((s) => s.dataset.card))
  check('9-4 卡片顺序：细纲 → 写到的人 → 本章伏笔 → 词/数值 → 约束 → 纪律',
    JSON.stringify(cards.filter((x) => ['goal', 'people', 'fores', 'terms'].includes(x))) === JSON.stringify(['goal', 'people', 'fores', 'terms']), cards)
  /* 第 10 批 E-4 加了「章末自检」卡，它排在写作纪律之后，成为最后一卡 */
  check('9-4 「写作纪律」在「章末自检」之前、自检是最后一卡',
    cards.indexOf('disc') >= 0 && cards[cards.length - 1] === 'check' && cards.indexOf('disc') < cards.indexOf('check'), cards)

  const discClosed = await page.evaluate(() => {
    const s = document.querySelector('[aria-label="随查"] section[data-card="disc"]')
    const btn = s?.querySelector('button[aria-expanded]')
    return { expanded: btn?.getAttribute('aria-expanded'), hasBody: !!document.querySelector('#aside-body-disc') }
  })
  check('9-4 「写作纪律」默认收起（aria-expanded=false 且 body 不在 DOM）',
    discClosed.expanded === 'false' && discClosed.hasBody === false, discClosed)

  await page.click('[aria-label="随查"] section[data-card="disc"] button[aria-expanded]')
  await sleep(250)
  const opened = await page.evaluate(() => ({
    expanded: document.querySelector('[aria-label="随查"] section[data-card="disc"] button[aria-expanded]')?.getAttribute('aria-expanded'),
    hasBody: !!document.querySelector('#aside-body-disc'),
    stored: localStorage.getItem('nf:aside-cards'),
  }))
  /* 默认折叠是 ['disc','check']，展开 disc 后只剩 check 还折着 */
  check('9-4 点开展开：body 出现并落盘',
    opened.expanded === 'true' && opened.hasBody && (() => {
      try {
        const a = JSON.parse(opened.stored ?? '[]')
        return Array.isArray(a) && !a.includes('disc') && a.includes('check')
      } catch { return false }
    })(), opened)

  await page.reload()
  await page.waitForSelector(TA, { timeout: 20000 })
  await sleep(800)
  const afterReload = await page.evaluate(() => !!document.querySelector('#aside-body-disc'))
  check('9-4 重开保持展开（折叠态按本机记）', afterReload === true)

  /* 一屏：900 高下细纲 / 写到的人 / 本章伏笔 三卡都在随查栏可视范围内 */
  const one = await page.evaluate(() => {
    const aside = document.querySelector('[aria-label="随查"]')
    const ar = aside.getBoundingClientRect()
    const out = {}
    for (const id of ['goal', 'people', 'fores']) {
      const el = aside.querySelector(`section[data-card="${id}"]`)
      out[id] = el ? Math.round(el.getBoundingClientRect().bottom - ar.top) : -1
    }
    out.asideH = Math.round(ar.height)
    return out
  })
  check('9-4 900px 高一屏能同时看到细纲 + 写到的人 + 本章伏笔',
    one.goal > 0 && one.people > 0 && one.fores > 0 && one.fores <= one.asideH, one)
  await ctx.close()
}

/* ── 9-5 统计一屏可见 ── */
for (const [w, h] of [[1440, 900], [1366, 768]]) {
  const { ctx, page } = await fresh({ w, h })
  const vis = await page.evaluate(() => {
    const pick = (s) => document.querySelector(s)
    const one = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), w: Math.round(r.width) }
    }
    return {
      vh: window.innerHeight,
      title: one(pick('input[aria-label="章节标题"]')),
      words: one(pick('[data-testid="manuscript-words"]')),
      goal: one(pick('[data-testid="manuscript-goal"]')),
      save: one(pick('[data-testid="save-dot"]')),
    }
  })
  const inView = ['title', 'words', 'goal', 'save'].every((k) => vis[k] && vis[k].top >= 0 && vis[k].bottom <= vis.vh && vis[k].w > 0)
  check(`9-5 ${w}×${h}：章标题 / 字数 / 目标进度 / 保存状态 全在视口内`, inView, vis)
  await ctx.close()
}

await browser.close()
server.kill()
const fail = R.filter((x) => !x).length
console.log(`\n${R.length - fail}/${R.length} 通过`)
process.exit(fail ? 1 : 0)
