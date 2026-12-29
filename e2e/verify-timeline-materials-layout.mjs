/**
 * 年表 / 素材库 布局与首屏契约（批次 F 收口）。
 *
 * 8 条断言，全部按最小窗口 960×620 与 1440×900 实测：
 *   1) 年表轴视图内没有任何横向可滚容器
 *   2) 轴块高 ≤ 600、12 个节点全在，且内容宽 == 可视宽
 *   3) 年表列表进入时「当前展开 0 张」
 *   4) 素材列表进入时「当前展开 0 张」
 *   5) 卡片视图有「+ 记一条素材」，点完素材数 +1
 *   6) 0 条素材时卡片文案含「还没有素材」且带建入口
 *   7) 0 条年表时 main 内按钮 ≥ 3，点「加第一个节点」落库 1 条
 *   8) 卡片网格 960 → 2 列、1440 → 3 列
 *
 * 跑法：先 npm run build，再 node e2e/verify-timeline-materials-layout.mjs。独立端口 4351。
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync } from 'node:fs'
import { enterWorkbench } from './enter.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_TLMAT_LAYOUT_PORT ?? 4351)
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
process.on('exit', () => { if (!server.killed) server.kill() })
let up = false
for (let i = 0; i < 60; i++) {
  try { if ((await fetch(BASE)).ok) { up = true; break } } catch { /* 还没起来 */ }
  await sleep(250)
}
if (!up) { console.error('preview 没起来'); process.exit(1) }

let chromium
try { ;({ chromium } = await import('playwright')) } catch { console.error('缺 playwright'); process.exit(1) }
const pdir = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
const exe = process.env.NF_CHROMIUM || (existsSync(pdir)
  ? readdirSync(pdir).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => b.split('-')[1] - a.split('-')[1])
      .map((d) => path.join(pdir, d, 'chrome-win64', 'chrome.exe')).find(existsSync)
  : null)
const browser = await chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) })

const R = []
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : `  (应为 ${JSON.stringify(expected)})`}`)
  R.push(ok)
  return ok
}
const info = (name, value) => console.log(`INFO  ${name}: ${JSON.stringify(value)}`)

const readTable = (page, name) => page.evaluate((tbl) => new Promise((res) => {
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const req = r.result.transaction(tbl, 'readonly').objectStore(tbl).getAll()
    req.onsuccess = () => res(req.result)
  }
}), name)

const clean = (page, tables) => page.evaluate((tbls) => new Promise((res) => {
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const tx = r.result.transaction(tbls, 'readwrite')
    tbls.forEach((t) => tx.objectStore(t).clear())
    tx.oncomplete = () => res(true)
  }
}), tables)

const gotoHash = async (page, hash) => {
  await page.goto(`${BASE}/#${hash}`)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await sleep(900)
}

try {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 620 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))

  await page.goto(BASE)
  await sleep(300)
  await page.evaluate(async () => {
    localStorage.setItem('nf:sync-token', 'e2e')
    localStorage.setItem('nf:sync-user', 'e2e')
    localStorage.setItem('nf:active-role', '作者')
    localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
    await new Promise((res, rej) => {
      const r = indexedDB.open('novel-forge')
      r.onerror = () => rej(r.error)
      r.onsuccess = () => {
        const db = r.result
        const now = Date.now()
        const tx = db.transaction(['projects', 'chapters', 'timeline', 'materials'], 'readwrite')
        tx.objectStore('projects').put({
          id: 1, gid: crypto.randomUUID(), title: '布局契约', genreGroup: '仙侠', subGenres: [], tags: [], pitch: '',
          channel: '男频免费', targetWords: 900000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
          startDate: '2026-01-01', createdAt: now, updatedAt: now,
        })
        for (let i = 1; i <= 24; i++) {
          tx.objectStore('chapters').put({
            id: i, gid: crypto.randomUUID(), projectId: 1, index: i, title: `第${i}章`, goal: '', conflict: '',
            hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, content: '雪落在青石阶上。', status: 'planned',
            createdAt: now, updatedAt: now,
          })
        }
        for (let i = 1; i <= 12; i++) {
          tx.objectStore('timeline').put({
            id: i, gid: crypto.randomUUID(), projectId: 1, order: i,
            name: ['灵气初现', '北境大战', '禁灵令', '雪夜之变', '沈家被逐', '铜钥匙铸成', '西市大火', '天象异动', '塔成', '旧案重开', '谢家流放', '当下'][i - 1],
            when: ['三百年前', '二百四十年前', '二百年前', '一百八十年前', '一百七十年前', '一百五十年前', '一百二十年前', '八十年前', '六十年前', '四十年前', '三十年前', '今年'][i - 1],
            chapter: [12, 15, 3, 1, 20, 6, 18, null, 24, 22, 16, 2][i - 1],
            detail: '发生了一件事。', effect: '影响到现在。', createdAt: now, updatedAt: now,
          })
        }
        for (let i = 1; i <= 16; i++) {
          tx.objectStore('materials').put({
            id: i, gid: crypto.randomUUID(), projectId: 1,
            kind: i % 3 === 0 ? '桥段' : i % 3 === 1 ? '灵感' : '资料',
            title: `素材 ${i}`, content: `第 ${i} 条：一个能用的细节。`,
            tags: ['雪夜'], chapterRef: i % 4 === 0 ? i : null,
            order: i, createdAt: now, updatedAt: now,
          })
        }
        tx.oncomplete = () => res()
      }
    })
  })
  await sleep(400)
  await page.reload()
  await enterWorkbench(page)

  /* ---------- 1 / 2 年表轴 ---------- */
  await gotoHash(page, '/timeline')
  const axis = await page.evaluate(() => {
    const main = document.querySelector('main')
    const rows = [...main.querySelectorAll('[role="button"][title^="点开改"]')]
    const box = rows[0]?.parentElement
    const scrollers = [...main.querySelectorAll('*')].filter((e) => e.scrollWidth > e.clientWidth + 1)
    return {
      rows: rows.length,
      rowH: rows[0] ? Math.round(rows[0].getBoundingClientRect().height) : null,
      boxH: box ? Math.round(box.getBoundingClientRect().height) : null,
      scrollers: scrollers.length,
      innerW: box ? box.scrollWidth - box.clientWidth : null,
      docX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }
  })
  info('轴', axis)
  check('1. 年表轴视图内没有横向可滚容器', axis.scrollers, 0)
  check('2. 轴块高 ≤600 且 12 个节点全在、内容宽 == 可视宽',
    { h: axis.boxH <= 600, rows: axis.rows, fits: (axis.innerW ?? 0) <= 0 && axis.docX <= 0 },
    { h: true, rows: 12, fits: true })

  /* ---------- 3 年表列表默认收起 ---------- */
  await page.getByRole('button', { name: '列表', exact: true }).first().click()
  await sleep(600)
  const tlText = await page.locator('main').innerText()
  check('3. 年表列表进入时「当前展开 0 张」', /当前展开\s*0\s*张/.test(tlText), true)

  /* ---------- 4 素材列表默认收起 ---------- */
  await gotoHash(page, '/materials')
  await page.getByRole('button', { name: '列表', exact: true }).first().click()
  await sleep(700)
  const matText = await page.locator('main').innerText()
  check('4. 素材列表进入时「当前展开 0 张」', /当前展开\s*0\s*张/.test(matText), true)

  /* ---------- 5 卡片视图建一条 ---------- */
  await page.getByRole('button', { name: '卡片', exact: true }).first().click()
  await sleep(600)
  const addBtn = page.getByRole('button', { name: /记一条素材/ })
  check('5a. 卡片视图有「+ 记一条素材」', await addBtn.count() >= 1, true)
  const before = (await readTable(page, 'materials')).length
  await addBtn.first().click()
  await sleep(900)
  const after = (await readTable(page, 'materials')).length
  check('5b. 点完素材数 +1', after - before, 1)

  /* ---------- 8 卡片网格 960 / 1440 ---------- */
  await page.getByRole('button', { name: '卡片', exact: true }).first().click()
  await sleep(600)
  const cols = () => page.evaluate(() => {
    const card = document.querySelector('main article')
    const g = card?.parentElement
    return g ? getComputedStyle(g).gridTemplateColumns.split(' ').length : 0
  })
  const c960 = await cols()
  await page.setViewportSize({ width: 1440, height: 900 })
  await sleep(500)
  const c1440 = await cols()
  check('8. 卡片网格 960 → 2 列、1440 → 3 列', { c960, c1440 }, { c960: 2, c1440: 3 })
  await page.setViewportSize({ width: 960, height: 620 })
  await sleep(400)

  /* ---------- 6 / 7 空库 ---------- */
  await clean(page, ['materials', 'timeline'])
  await gotoHash(page, '/materials')
  const emptyMat = await page.locator('main').innerText()
  check('6. 0 条素材时卡片文案含「还没有素材」且带建入口',
    { text: /还没有素材/.test(emptyMat), btn: await page.getByRole('button', { name: /记一条素材/ }).count() >= 1 },
    { text: true, btn: true })

  await gotoHash(page, '/timeline')
  const emptyTl = await page.evaluate(() => {
    const main = document.querySelector('main')
    return { btns: main.querySelectorAll('button').length, text: main.innerText }
  })
  info('0 条年表', emptyTl)
  const ok7a = emptyTl.btns >= 3
  /* 空库时默认落在「列表」；轴空态的建入口在「时间轴」里 */
  await page.getByRole('button', { name: '时间轴', exact: true }).first().click()
  await sleep(500)
  await page.getByRole('button', { name: /加第一个节点/ }).first().click()
  await sleep(900)
  const tlAfter = (await readTable(page, 'timeline')).length
  check('7. 0 条年表时 main 内按钮 ≥3，点「加第一个节点」落库 1 条', { btns: ok7a, rows: tlAfter }, { btns: true, rows: 1 })

  check('页面无运行时异常', errors, [])

  console.log(`\nRESULT  ${R.filter(Boolean).length}/${R.length} PASS`)
  if (R.some((x) => !x)) process.exitCode = 1
} catch (err) {
  console.error('E2E ERROR', err)
  process.exitCode = 1
} finally {
  await browser.close()
  if (!server.killed) server.kill()
}
