/**
 * 正文保存链路回归（第 7 批 7-4 / 7-1 / 7-2）：状态点、失败横幅、重试、目标百分比、减号
 * 用法：node e2e/verify-manuscript-save.mjs   （需先 npm run build）
 *
 * 失败是「真失败」：把 IDBObjectStore.prototype.put 在页面里改掉，让 chapters 的写入
 * 真的抛错，走 flush 的 catch 分支。不是改 state 假装。
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync, readFileSync } from 'node:fs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_SAVE_PORT ?? 4242)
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

// 两章：130 字/目标 100 → 130%；240 字/目标 100 → 已超 140 字
const C1 = '雪'.repeat(130)
const C2 = '风'.repeat(240)
// 第 3 章专测段首缩进：第一段手打两个全角空格，第二段顶格（能区分 keep / strip / pad2）
const C3 = '\u3000\u3000第一段。\n第二段。'

const seed = (page) => page.evaluate((cfg) => new Promise((res) => {
  const { c1, c2, c3 } = cfg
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
    tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '保存回归', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '', channel: '男频免费', chapterWords: 2500, createdAt: now, updatedAt: now })
    tx.objectStore('chapters').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第一章 雪夜', goal: '', conflict: '', hookType: '', pleasureType: '', characterIds: [], wordTarget: 100, content: c1, status: 'draft', createdAt: now, updatedAt: now })
    tx.objectStore('chapters').put({ id: 2, gid: crypto.randomUUID(), projectId: 1, index: 2, title: '第二章 风起', goal: '', conflict: '', hookType: '', pleasureType: '', characterIds: [], wordTarget: 100, content: c2, status: 'draft', createdAt: now, updatedAt: now })
    tx.objectStore('chapters').put({ id: 3, gid: crypto.randomUUID(), projectId: 1, index: 3, title: '第三章 缩进', goal: '', conflict: '', hookType: '', pleasureType: '', characterIds: [], wordTarget: 0, content: c3, status: 'draft', createdAt: now, updatedAt: now })
    tx.oncomplete = () => res(true)
    tx.onerror = () => res(false)
  }
  r.onerror = () => res(false)
}), { c1: C1, c2: C2, c3: C3 })

const R = []
const check = (name, ok, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`)
  R.push(ok)
}

const probe = (page) => page.evaluate(() => {
  const dot = document.querySelector('[data-testid="save-dot"]')
  const banner = document.querySelector('[data-testid="save-failed-banner"]')
  return {
    dotState: dot?.getAttribute('data-state') ?? null,
    dotVisible: !!dot && dot.getBoundingClientRect().width > 0,
    saveText: dot?.closest('button')?.textContent?.trim() ?? null,
    banner: banner ? banner.textContent.replace(/\s+/g, ' ').trim() : null,
    goal: document.querySelector('[data-testid="manuscript-goal"]')?.textContent?.trim() ?? null,
    goalOver: document.querySelector('[data-testid="manuscript-goal"]')?.className.includes('text-danger-ink') ?? false,
    words: document.querySelector('[data-testid="manuscript-words"]')?.textContent?.trim() ?? null,
    wordsTitle: document.querySelector('[data-testid="manuscript-words"]')?.getAttribute('title') ?? null,
    session: document.querySelector('[data-testid="manuscript-words"]')?.parentElement?.textContent?.replace(/\s+/g, ' ') ?? null,
    ta: document.querySelector('#manuscript-body')?.value?.length ?? 0,
  }
})

/** 让 chapters 的写入真的失败（其余 store 照常，快照还能写） */
const breakWrites = (page) => page.evaluate(() => {
  window.__origPut = IDBObjectStore.prototype.put
  IDBObjectStore.prototype.put = function (...args) {
    if (this.name === 'chapters') throw new DOMException('磁盘写入失败（e2e 模拟）', 'UnknownError')
    return window.__origPut.apply(this, args)
  }
})
const healWrites = (page) => page.evaluate(() => {
  if (window.__origPut) IDBObjectStore.prototype.put = window.__origPut
})

const openPage = async (page, index) => {
  await page.goto(BASE + `/#/manuscript?index=${index}&t=${Date.now()}`)
  await page.waitForSelector('#manuscript-body', { timeout: 20000 })
  await sleep(900)
}

const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e)))
await page.goto(BASE)
await seed(page)
await openPage(page, 1)

// ── 7-4 正常态：点常驻、时间戳在 ──
const a = await probe(page)
console.log('INFO  初态:', JSON.stringify(a))
check('底栏有保存状态点', a.dotVisible === true, a.dotState)
check('底栏常态写着已存 + 时间', /已存 \d{1,2}:\d{2}/.test(a.saveText ?? ''), a.saveText)
check('常态点是绿的（saved）', a.dotState === 'saved', a.dotState)

// ── 7-1 目标百分比 ──
check('超目标报真实百分比 130%（不封顶成 100%）', a.goal === '130%', { goal: a.goal, words: a.words })
check('超目标时数字走危险色', a.goalOver === true)

// ── 7-3 字数口径 ──
check('字数带口径说明（含标点 / 不含标点）', /含标点/.test(a.wordsTitle ?? '') && /不含标点/.test(a.wordsTitle ?? ''), a.wordsTitle)

// ── 7-2 删字显示减号 ──
await page.locator('#manuscript-body').click()
await page.keyboard.press('Control+End')
for (let i = 0; i < 15; i++) await page.keyboard.press('Backspace')
await sleep(1200)
const b = await probe(page)
check('删 15 字后底栏用真减号「−15」', (b.session ?? '').includes('本轮 −15'), b.session)
check('删字后没有「+-」这种写法', !(b.session ?? '').includes('+-'), b.session)

// ── 7-4 真失败：横幅出现、不自动消失、点变红 ──
await breakWrites(page)
await page.keyboard.type('新增一句', { delay: 20 })
await sleep(1500)
const c = await probe(page)
console.log('INFO  失败态:', JSON.stringify(c))
check('写库失败弹出横幅', c.banner !== null, c.banner)
check('横幅说清了后果（关窗就没了）', /关掉窗口就没了/.test(c.banner ?? ''), c.banner)
check('横幅给重试入口', (c.banner ?? '').includes('重试保存'))
check('失败时底栏状态点变红', c.dotState === 'failed', c.dotState)
check('失败时底栏文案改成没存上', /没存上/.test(c.saveText ?? ''), c.saveText)

await sleep(3000)
const d = await probe(page)
check('横幅不会 3 秒自己消失', d.banner !== null)

// ── 7-4 重试成功后横幅收掉、点转绿 ──
await healWrites(page)
await page.locator('[data-testid="save-failed-banner"] button', { hasText: '重试保存' }).click()
await sleep(1800)
const e = await probe(page)
console.log('INFO  重试后:', JSON.stringify(e))
check('重试成功横幅消失', e.banner === null, e.banner)
check('重试成功后点转绿', e.dotState === 'saved', e.dotState)
check('重试后文案回到已存', /已存/.test(e.saveText ?? ''), e.saveText)

// ── 7-4 「知道了，先继续写」只关横幅，不假装存上 ──
await breakWrites(page)
await page.locator('#manuscript-body').click()
await page.keyboard.type('又一句', { delay: 20 })
await sleep(1500)
const f = await probe(page)
check('再次失败横幅重新弹出（不会因上次关过就不弹）', f.banner !== null)
await healWrites(page)
await page.locator('[data-testid="save-failed-banner"] button', { hasText: '知道了' }).click()
await sleep(600)
const g = await probe(page)
check('点「知道了」横幅收掉', g.banner === null, g.banner)
check('但状态点仍是红的（没假装存上）', g.dotState === 'failed', g.dotState)

// ── 7-1 超 200% 改口径 ──
await openPage(page, 2)
const h = await probe(page)
check('240 字 / 目标 100 → 说「已超 140 字」而不是 240%', h.goal === '已超 140 字', { goal: h.goal, words: h.words })
check('第二条无页面异常', errs.length === 0, errs)

// ── 7-5 导出三种段首口径（窄窗口走「更多」菜单） ──
{
  const ctx2 = await browser.newContext({ viewport: { width: 1100, height: 820 }, acceptDownloads: true })
  const p2 = await ctx2.newPage()
  const errs2 = []
  p2.on('pageerror', (e) => errs2.push(String(e)))
  await p2.goto(BASE)
  await seed(p2)
  await openPage(p2, 3)
  await sleep(400)

  const grab = async (label) => {
    await p2.getByTitle('复制、导出、场景分隔').click()
    await sleep(200)
    const [dl] = await Promise.all([
      p2.waitForEvent('download', { timeout: 15000 }),
      p2.getByRole('button', { name: label, exact: true }).click(),
    ])
    await sleep(200)
    return readFileSync(await dl.path(), 'utf8')
  }

  const def = await grab('导出本章')
  const keep = await grab('导出（保留段首缩进）')
  const pad2 = await grab('导出（段首补两字符）')
  console.log('INFO  默认导出:', JSON.stringify(def))
  console.log('INFO  保留缩进:', JSON.stringify(keep))
  console.log('INFO  补两字符:', JSON.stringify(pad2))

  check('默认导出仍是老口径：段首缩进被清掉', def.includes('\n\n第一段。\n\n第二段。'), def)
  check('保留段首缩进：第一段的两个全角空格还在', keep.includes('\n\n\u3000\u3000第一段。'), keep)
  check('保留段首缩进：原本顶格的第二段不硬加缩进', keep.includes('\n\n第二段。'), keep)
  check('补两字符：两段都以两个全角空格开头', pad2.includes('\n\n\u3000\u3000第一段。') && pad2.includes('\n\n\u3000\u3000第二段。'), pad2)
  check('导出末尾附了双口径字数', /含标点 \d[\d,]* 字｜不含标点 \d[\d,]* 字/.test(def), def.split('---').pop())
  check('窄窗口导出无页面异常', errs2.length === 0, errs2)
  await ctx2.close()
}

console.log(`\n${R.filter(Boolean).length}/${R.length} PASS`)
await browser.close()
server.kill()
process.exit(R.every(Boolean) ? 0 : 1)
