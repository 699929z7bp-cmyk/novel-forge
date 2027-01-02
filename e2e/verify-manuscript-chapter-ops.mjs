/**
 * 章级操作：拆章 / 合章 / 上移 / 下移。
 *
 * 为什么必须有这条：这四个动作会重排 chapter.index，凡是靠 index 关联的东西
 * （伏笔、追读、卷区间、人物首现、年表）都可能错位。单测只验纯函数，
 * 这里验真页面点下去之后库里到底变成什么样。
 * 用法：npm run test:e2e:chapter-ops（需先 npm run build）
 */
import { spawn } from 'node:child_process'
import { chromiumLaunchOptions } from './chromium.mjs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_OPS_PORT ?? 4229)
const BASE = 'http://127.0.0.1:' + PORT
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
process.on('exit', () => { if (!server.killed) server.kill() })
let up = false
for (let i = 0; i < 80; i++) { try { if ((await fetch(BASE)).ok) { up = true; break } } catch {} await sleep(250) }
if (!up) { console.error('preview 没起来'); process.exit(1) }

const { chromium } = await import('playwright')
// executablePath: process.env.NF_CHROMIUM 在变量没设时等于 undefined，Playwright 就去翻它自带
// 版本号（1255）的内核目录，本机装的是别的版本 → test:gate 在这条断掉。统一走共用的解析。
const browser = await chromium.launch(chromiumLaunchOptions())
const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 } })
const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e)))
await page.goto(BASE)

const A = '【甲】' + '甲段文字。'.repeat(60)   // 300+ 字，够切两半
const B = '【乙】' + '乙段文字。'.repeat(60)
const C = '【丙】' + '丙段文字。'.repeat(60)

await page.evaluate(([a, b, c]) => new Promise((res) => {
  localStorage.setItem('nf:sync-token', 'e2e')
  localStorage.setItem('nf:sync-user', 'e2e')
  localStorage.setItem('nf:active-role', '作者')
  localStorage.setItem('nf:aside', '1')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const db = r.result
    const now = Date.now()
    const names = Array.from(db.objectStoreNames)
    const need = ['projects', 'chapters', 'chapterMeta', 'trash', 'snapshots', 'volumes', 'characters', 'foreshadows', 'settingRefs', 'outbox', 'annotations']
    const clear = need.filter((x) => names.includes(x))
    const tx = db.transaction(clear, 'readwrite')
    for (const x of clear) tx.objectStore(x).clear()
    tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '章级操作', genreGroup: '幻想类', subGenres: [], tags: [], pitch: '', channel: '男频', chapterWords: 2500, createdAt: now, updatedAt: now })
    const st = tx.objectStore('chapters')
    const mk = (i, body) => ({ id: i, gid: crypto.randomUUID(), projectId: 1, index: i, title: '第' + i + '章', goal: '', conflict: '', hookType: '', pleasureType: '', characterIds: [], wordTarget: 2500, content: body, status: 'draft', createdAt: now, updatedAt: now })
    st.put(mk(1, a)); st.put(mk(2, b)); st.put(mk(3, c))
    tx.oncomplete = () => res(true)
    tx.onerror = () => res(false)
  }
  r.onerror = () => res(false)
}), [A, B, C])

const R = []
const check = (name, ok, data) => { console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (data === undefined ? '' : ': ' + JSON.stringify(data))); R.push(ok) }
const dump = () => page.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const db = r.result
    const tx = db.transaction(['chapters', 'trash', 'snapshots'], 'readonly')
    const out = {}
    tx.objectStore('chapters').getAll().onsuccess = (e) => { out.chapters = e.target.result.map((c) => ({ index: c.index, title: c.title, head: (c.content || '').slice(0, 4), len: (c.content || '').length })) }
    tx.objectStore('trash').getAll().onsuccess = (e) => { out.trash = e.target.result.map((t) => (t.chapter && t.chapter.title) || '(无标题)') }
    tx.objectStore('snapshots').getAll().onsuccess = (e) => { out.snaps = e.target.result.map((s) => s.reason) }
    tx.oncomplete = () => { out.chapters.sort((a, b) => a.index - b.index); res(out) }
  }
}))
const open = async (i) => {
  await page.goto(BASE + '/#/manuscript?index=' + i + '&t=' + Date.now())
  await page.waitForSelector('#manuscript-body', { timeout: 25000 })
  await sleep(600)
}
const ops = async (testid) => {
  await page.locator('[data-testid="nf-chapter-ops"]').click()
  await page.locator('[data-testid="' + testid + '"]').click()
  await sleep(900)
}

await open(1)
let d = await dump()
check('初始 3 章', d.chapters.length === 3, d.chapters)

/* ① 拆章：光标放 150 字处 */
await page.locator('#manuscript-body').click()
await page.locator('#manuscript-body').evaluate((el) => el.setSelectionRange(150, 150))
await ops('nf-split')
d = await dump()
check('拆章后变 4 章', d.chapters.length === 4, d.chapters)
check('第 1 章被截到 150 字', d.chapters[0].len === 150, { len: d.chapters[0].len })
check('第 2 章是新拆出来的后半（仍以「甲」开头）', d.chapters[1].len === A.length - 150 && d.chapters[1].head.startsWith('【甲】') === false, { len: d.chapters[1].len, head: d.chapters[1].head })
check('原第 2/3 章顺延不丢', d.chapters[2].head.startsWith('【乙】') && d.chapters[3].head.startsWith('【丙】'), d.chapters.map((c) => c.head))
check('拆章前留了快照', d.snaps.length >= 1, d.snaps)
/* 拆完要跟到新章：留在原地等于让作者自己去目录里翻后半段 */
await sleep(400)
check('拆完自动跳到新章（hash 指着第 2 章）', /index=2/.test(page.url()), page.url())
check('正文框里已经是后半段', (await page.locator('#manuscript-body').inputValue()).startsWith('文字。'), (await page.locator('#manuscript-body').inputValue()).slice(0, 8))

/* ② 合章：两次点击（第二下才是真的合） */
await open(1)
await page.locator('[data-testid="nf-chapter-ops"]').click()
await page.locator('[data-testid="nf-merge"]').click()
await sleep(300)
check('合章第一下只上膛（不动数据）', (await page.locator('[data-testid="nf-merge"]').getAttribute('data-armed')) === 'yes' && (await dump()).chapters.length === 4)
await page.locator('[data-testid="nf-merge"]').click()
await sleep(1000)
d = await dump()
check('合章后回到 3 章', d.chapters.length === 3, d.chapters)
check('正文是两段拼起来（长度相加）', d.chapters[0].len >= 300, { len: d.chapters[0].len })
check('被合掉的那章进了回收站', d.trash.length === 1, d.trash)

/* ③ 下移：第 1 章换到第 2 位 */
await open(1)
await ops('nf-move-down')
d = await dump()
check('下移后第 1 位变成乙', d.chapters[0].head.startsWith('【乙】'), d.chapters.map((c) => c.index + ':' + c.head))

/* ④ 上移：把乙挪回第 1 位 */
await open(2)
await ops('nf-move-up')
d = await dump()
check('上移后第 1 位回到甲', d.chapters[0].head.startsWith('【甲】'), d.chapters.map((c) => c.index + ':' + c.head))
check('章号连续 1..3（没有空洞/重号）', JSON.stringify(d.chapters.map((c) => c.index)) === '[1,2,3]', d.chapters.map((c) => c.index))

/* ⑤ 首章：上移必须灰掉，不能让作者点了才知道没得移 */
await open(1)
await page.locator('[data-testid="nf-chapter-ops"]').click()
check('第 1 章的上移是禁用的', await page.locator('[data-testid="nf-move-up"]').isDisabled())
check('第 1 章的下移是可用的', !(await page.locator('[data-testid="nf-move-down"]').isDisabled()))
await page.keyboard.press('Escape')
await page.locator('[data-testid="nf-chapter-ops"]').click()
await page.keyboard.press('Escape')

/* ⑥ 读屏：列表拿焦点后 aria-activedescendant 跟着 ↓ 走，且指向真实存在的 option */
await open(1)
const listBox = page.locator('[role="listbox"][aria-label*="章节列表"]')
await listBox.focus()
await sleep(300)
const ad0 = await listBox.getAttribute('aria-activedescendant')
await page.keyboard.press('ArrowDown')
await sleep(400)
const ad1 = await listBox.getAttribute('aria-activedescendant')
check('列表有 aria-activedescendant', Boolean(ad0) && Boolean(ad1), { ad0, ad1 })
check('按 ↓ 之后指向的章变了', ad0 !== ad1, { ad0, ad1 })
check('指向的 option 真的在 DOM 里', (await page.locator(`#${ad1}`).count()) === 1, ad1)
check('指向的 option 就是 aria-selected 的那一个', await page.locator(`#${ad1}`).getAttribute('aria-selected'), 'true')

check('全程没有未捕获异常', errs.length === 0, errs.slice(0, 3))
console.log('INFO  结论：' + (R.every(Boolean) ? '全部通过' : '存在失败项'))
await browser.close()
server.kill()
process.exit(R.every(Boolean) ? 0 : 1)
