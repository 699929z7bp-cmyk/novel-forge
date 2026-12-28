/**
 * 素材 → 正文 冒烟（把 6,083 条从「能看」变成「写作时能直接用」）。
 *
 * 验六件事：
 * 1. 正文页随查栏有一张「素材」卡，默认收起（不白付 1.1MB 索引）；
 * 2. 展开后索引自动载入，计数行显示全库 6,083 条；
 * 3. 搜「退婚」有命中，命中卡片上有「插入」按钮；
 * 4. 把光标放在正文中间再插：素材落在光标处、前后各有一行、字数增加，且不以【分类 · 框架】出处行开头；
 * 5. 撤销一步能退回插入前的长度；
 * 6. 全程无未捕获异常。
 *
 * 跑法：先 npm run build，再 node e2e/verify-material-insert.mjs
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync } from 'node:fs'
import { enterWorkbench } from './enter.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_MI_ST ?? 4371)
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  cwd: root,
  stdio: 'ignore',
})
process.on('exit', () => {
  if (!server.killed) server.kill()
})
let up = false
for (let i = 0; i < 60; i++) {
  try {
    if ((await fetch(BASE)).ok) {
      up = true
      break
    }
  } catch {
    await sleep(250)
  }
}
if (!up) {
  console.error('preview 没起来')
  process.exit(1)
}

let chromium
try {
  ;({ chromium } = await import('playwright'))
} catch {
  console.error('缺 playwright')
  process.exit(1)
}
const pdir = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
const exe =
  process.env.NF_CHROMIUM ||
  (existsSync(pdir)
    ? readdirSync(pdir)
        .filter((d) => /^chromium-\d+$/.test(d))
        .sort((a, b) => b.split('-')[1] - a.split('-')[1])
        .map((d) => path.join(pdir, d, 'chrome-win64', 'chrome.exe'))
        .find(existsSync)
    : null)

const browser = await chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) })
const R = []
const check = (n, a, e) => {
  const ok = JSON.stringify(a) === JSON.stringify(e)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}: ${JSON.stringify(a)}${ok ? '' : ` (应为 ${JSON.stringify(e)})`}`)
  R.push(ok)
}
const near = (n, a, e) => {
  const ok = String(a).trim() === String(e).trim()
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}: ${JSON.stringify(a)}${ok ? '' : ` (应为 ${JSON.stringify(e)})`}`)
  R.push(ok)
}

const BODY =
  '我站在山门外，雪一直下。灯在很远的地方亮着，看不清是谁家的。' +
  '我把手插进袖子里，等天亮。远处有人咳嗽，一声，两声，然后静下来。' +
  '风把旗子吹得响，我抬头看了一眼，又低下去。'

try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))

  await page.goto(BASE)
  await page.evaluate(
    async (BODY) => {
      localStorage.setItem('nf:sync-token', 'e2e')
      localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
      await new Promise((resolve) => {
        const r = indexedDB.open('novel-forge')
        r.onsuccess = () => {
          const db = r.result
          const now = Date.now()
          const tx = db.transaction(['projects', 'chapters', 'materials'], 'readwrite')
          tx.objectStore('projects').put({
            id: 1,
            gid: crypto.randomUUID(),
            title: '素材插入冒烟',
            genreGroup: '玄幻',
            subGenres: ['东方玄幻'],
            tags: [],
            pitch: '',
            channel: '男频免费',
            targetWords: 500000,
            chapterWords: 2000,
            dailyWords: 4000,
            createdAt: now,
            updatedAt: now,
          })
          tx.objectStore('chapters').put({
            id: 1,
            gid: crypto.randomUUID(),
            projectId: 1,
            index: 1,
            title: '第 1 章',
            goal: '',
            conflict: '',
            hookType: '',
            pleasureType: '',
            characterIds: [],
            wordTarget: 2000,
            content: BODY,
            status: 'draft',
            createdAt: now,
            updatedAt: now,
          })
          /* 正文页素材卡（批次 C）只列本项目素材，内置库改成一条外链，
             所以要插就得先有一条自己的素材 */
          tx.objectStore('materials').put({
            id: 1,
            gid: crypto.randomUUID(),
            projectId: 1,
            kind: '桥段',
            title: '退婚场面',
            content: '退婚那天下了雨。他把婚书放在桌上，推过去，手没有抖。\n她看了很久，才伸手把它折起来。',
            tags: ['退婚'],
            chapterRef: null,
            order: 0,
            createdAt: now,
            updatedAt: now,
          })
          tx.objectStore('materials').put({
            id: 2,
            gid: crypto.randomUUID(),
            projectId: 1,
            kind: '开篇',
            title: '退婚逆袭·开篇骨架',
            content: '【开篇】{小说类型}里，主角在{场合}被退婚。\n钩子：{反转方式}，让读者想知道他接下来怎么翻。',
            tags: ['退婚'],
            chapterRef: null,
            order: 1,
            createdAt: now,
            updatedAt: now,
          })
          tx.oncomplete = () => resolve(true)
          tx.onerror = () => resolve(false)
        }
        r.onerror = () => resolve(false)
      })
    },
    BODY,
  )
  await sleep(400)
  await page.reload()
  await enterWorkbench(page)

  /* ---------- 打开第 1 章正文 ---------- */
  await page.goto(`${BASE}/#/manuscript?index=1`)
  await page.waitForSelector('#manuscript-body', { timeout: 25000 })
  const bodyEl = page.locator('#manuscript-body')
  near('正文载入', (await bodyEl.inputValue()).length > 40, true)

  /* 随查栏开着才有卡（窄窗口默认收起） */
  const aside = page.locator('aside[aria-label="随查"]')
  if (!(await aside.isVisible().catch(() => false))) {
    await page.getByRole('button', { name: /随查/ }).first().click()
    await sleep(600)
  }
  await page.waitForSelector('aside[aria-label="随查"]', { timeout: 15000 })

  const card = page.locator('section[data-card="mat"]')
  check('随查里有一张素材卡', await card.count(), 1)
  check('素材卡默认收起', await card.locator('button[aria-expanded]').first().getAttribute('aria-expanded'), 'false')

  /* ---------- 展开 → 索引自动载入 ---------- */
  await card.locator('button[aria-expanded]').first().click()
  await sleep(200)
  check('展开后 aria-expanded 为 true', await card.locator('button[aria-expanded]').first().getAttribute('aria-expanded'), 'true')

  /* 正文页素材卡（批次 C）：只给本项目素材，内置库退成一条外链，
     所以这里数的是「本项目 N 条」，不再有「全库 6083 条 / 104 万字」那行。 */
  const countLine = card.locator('[data-testid="mat-mine-count"]')
  await countLine.waitFor({ timeout: 25000 })
  check('计数行写本项目条数', /本项目\s*2\s*条/.test(await countLine.innerText()), true)
  check('内置库退成「去素材库找」外链', (await card.getByRole('link', { name: /去素材库找/ }).count()) === 1, true)

  /* ---------- 搜索 ---------- */
  const input = card.locator('input[aria-label="搜素材"]')
  await input.fill('退婚')
  await sleep(600)
  const insertBtns = card.locator('[data-testid="mat-insert"]')
  const nHit = await insertBtns.count()
  check('搜「退婚」有命中', nHit > 0, true)
  // 本项目素材卡的第二行是「分类 · 叙事 / 提示词」，内置库那条才写字数
  check(
    '命中卡片写明分类与段落类型（作者能判断这条够不够用）',
    /桥段\s*·/.test(await card.locator('[data-testid="mat-insert"]').first().locator('xpath=../..').innerText()),
    true,
  )

  /* ---------- 把光标放到正文中间再插 ---------- */
  const before = await bodyEl.inputValue()
  const caret = 20
  await page.evaluate((c) => {
    const el = document.getElementById('manuscript-body')
    el.focus()
    el.setSelectionRange(c, c)
  }, caret)
  await insertBtns.first().click()
  await sleep(900)
  const after = await bodyEl.inputValue()

  check('插入后字数变多', after.length > before.length, true)
  check('插入点前 20 字原样保留', after.slice(0, caret) === before.slice(0, caret), true)
  check('插入点后原文原样保留（只是被推到后面）', after.endsWith(before.slice(caret)), true)
  check('插入块不以出处行【分类 · 框架】开头（正文里自带的【第一步…】不算）', !/^【[^】]{0,40}】\n/.test(after.slice(caret + 1)), true)
  check('插入块前面有一行换行（没和上一段黏住）', after[caret] === '\n', true)
  const inserted = after.slice(caret + 1, after.length - (before.length - caret))
  check('插入的块是多段（至少两段，段间单换行）', inserted.split('\n').length >= 2, true)
  check('插入块里没有空行', !/\n\s*\n/.test(inserted), true)

  /* ---------- 光标落在块末，接着写不用自己找 ---------- */
  const caretAfter = await page.evaluate(() => document.getElementById('manuscript-body').selectionStart)
  check('插入后光标落在插入块之后（接着往下写）', caretAfter > caret + 5 && caretAfter <= after.length, true)

  /* ---------- 撤销一步退回 ---------- */
  await bodyEl.click()
  await page.keyboard.press('Control+z')
  await sleep(900)
  const undone = await bodyEl.inputValue()
  near('撤销一步回到插入前', undone.length, before.length)
  check('撤销后开头仍是原文', undone.slice(0, 30), before.slice(0, 30))

  /* ---------- 提示词骨架：正文里带 {…} 占位，插进去要提醒改写成叙事 ---------- */
  await input.fill('骨架')
  await sleep(700)
  await card.locator('[data-testid="mat-insert"]').first().click()
  await sleep(900)
  check('插入提示词骨架时 toast 提醒改写', (await page.locator('body').innerText()).includes('提示词骨架'), true)
  await bodyEl.click()
  await page.keyboard.press('Control+z')
  await sleep(700)

  check('全程无页面异常', errors, [])
  await ctx.close()
} catch (e) {
  console.error('FATAL', e)
  R.push(false)
} finally {
  await browser.close()
}
const p = R.filter(Boolean).length
console.log(`\n===== ${p}/${R.length} PASS =====`)
// preview 子进程会抱住事件循环，必须显式杀掉再退，否则 gate 会挂在这一步
server.kill()
await sleep(300)
process.exit(p === R.length ? 0 : 1)
