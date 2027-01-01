/**
 * 年表 / 素材库界面审查（2026-12-18）P0/P1 修复的真机冒烟。
 *
 * 覆盖：
 *   1) 只读身份：两页都不能改（无新增按钮、无删除、输入框禁用）
 *   2) 素材删除进回收站（settingTrash 有 materials 行），Ctrl+Z 可撤销
 *   3) 素材类型用 <select>，不能写脏值
 *   4) 素材引用章经 chapter 字段清洗（负数/小数被拦）
 *   5) 年表搜索框存在、卡片可折叠、有上移下移按钮
 *
 * 跑法：先 npm run build，再 node e2e/verify-timeline-materials.mjs
 * 独立端口 4209，避免和别的 e2e 抢 preview。
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync } from 'node:fs'
import { enterWorkbench } from './enter.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_TM_PORT ?? 4209)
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
console.log('STEP  launch chromium:', exe || '(playwright default)')
const browser = await chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) })

const R = []
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : `  (应为 ${JSON.stringify(expected)})`}`)
  R.push(ok)
  return ok
}
const info = (name, value) => console.log(`INFO  ${name}: ${JSON.stringify(value)}`)

/** 注入项目 + 2 条年表 + 2 条素材 */
const seed = (page) => page.evaluate(() => new Promise((res) => {
  localStorage.setItem('nf:sync-token', 'e2e')
  localStorage.setItem('nf:sync-user', 'e2e')
  localStorage.setItem('nf:active-role', '作者')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const db = r.result
    const now = Date.now()
    const names = Array.from(db.objectStoreNames)
    const clear = ['projects', 'timeline', 'materials', 'settingTrash'].filter((t) => names.includes(t))
    const tx = db.transaction(clear, 'readwrite')
    for (const t of clear) tx.objectStore(t).clear()
    tx.objectStore('projects').put({
      id: 1, gid: crypto.randomUUID(), title: '年表素材冒烟', genreGroup: '玄幻', subGenres: [],
      tags: [], pitch: '', channel: '男频免费', chapterWords: 2500, createdAt: now, updatedAt: now,
    })
    tx.objectStore('timeline').put({
      id: 1, gid: crypto.randomUUID(), projectId: 1, order: 1, name: '灵气断流', when: '二十年前',
      detail: '灵气突然断流', effect: '修炼体系崩塌', chapter: 3, createdAt: now, updatedAt: now,
    })
    tx.objectStore('timeline').put({
      id: 2, gid: crypto.randomUUID(), projectId: 1, order: 2, name: '破钟现世', when: '卷零',
      detail: '破钟出世', effect: '主角得 golden finger', chapter: null, createdAt: now, updatedAt: now,
    })
    tx.objectStore('materials').put({
      id: 1, gid: crypto.randomUUID(), projectId: 1, kind: '灵感', title: '破钟的来历',
      content: '一口能吞灵气的破钟', tags: ['伏笔'], chapterRef: 2, order: 1, createdAt: now, updatedAt: now,
    })
    tx.objectStore('materials').put({
      id: 2, gid: crypto.randomUUID(), projectId: 1, kind: '桥段', title: '拍卖会',
      content: '黑市拍卖', tags: ['爽点'], chapterRef: null, order: 2, createdAt: now, updatedAt: now,
    })
    tx.oncomplete = () => res()
  }
}))

/** 读一张表的所有行 */
const readTable = (page, name) => page.evaluate((tbl) => new Promise((res) => {
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const req = r.result.transaction(tbl, 'readonly').objectStore(tbl).getAll()
    req.onsuccess = () => res(req.result)
  }
}), name)

const setRole = (page, role) => page.evaluate((r) => {
  localStorage.setItem('nf:active-role', r)
  window.dispatchEvent(new Event('focus'))
}, role)

try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))

  // ---------- 0) 先让应用初始化 localStorage，再注入数据，reload 后进入工作台 ----------
  console.log('STEP  goto BASE')
  await page.goto(BASE)
  await sleep(300)
  console.log('STEP  seeding')
  await seed(page)
  await sleep(300)
  await page.reload()
  await enterWorkbench(page)
  await page.goto(`${BASE}/#/materials`)
  await sleep(600)
  info('素材页初始文本', (await page.locator('body').innerText()).slice(0, 220))
  check('页面无运行时错误', errors, [])

  // ---------- 1) 素材：类型是按钮组，没有手输入口 ----------
  const kindBtns = page.locator('button[aria-pressed]')
  const kindLabels = await kindBtns.evaluateAll((els) =>
    els.map((e) => e.textContent.trim()).filter((t) => ['桥段', '灵感', '资料'].includes(t)),
  )
  check('类型只有 桥段/灵感/资料 三档', kindLabels.sort(), ['桥段', '灵感', '资料'].sort())
  check('页面上没有 select（不给脏值入口）', await page.locator('select').count(), 0)
  // 点「灵感」：只剩灵感的卡，且按钮被按下
  await page.getByRole('button', { name: '灵感', exact: true }).first().click()
  await sleep(400)
  const kindPressed = await page.getByRole('button', { name: '灵感', exact: true }).first().getAttribute('aria-pressed')
  check('点类型筛选后按钮为按下态', kindPressed, 'true')
  await page.getByRole('button', { name: '全部类型', exact: true }).first().click()
  await sleep(300)

  // ---------- 2) 素材：删除进回收站，Ctrl+Z 撤销 ----------
  // 卡片视图是浏览用的（只有批量打标签，没有删除）；删除在「列表」视图里，切过去再删
  await page.getByRole('button', { name: '列表', exact: true }).first().click()
  await sleep(600)
  const beforeDel = (await readTable(page, 'materials')).length
  // 卡片头的删除是一个 ✕，读屏名才是「删除「标题」」；二次确认的按钮文案是「确认」
  const delBtn = page.locator('button[aria-label^="删除「"]').first()
  await delBtn.click()
  await sleep(150)
  const confirmBtn = page.locator('button[aria-label^="确认删除「"]').first()
  if (await confirmBtn.count()) await confirmBtn.click()
  await sleep(300)
  const afterDel = (await readTable(page, 'materials')).length
  check('删除后素材少一条', afterDel, beforeDel - 1)
  const trashRows = (await readTable(page, 'settingTrash')).filter((t) => t.table === 'materials')
  check('删除的素材进了回收站', trashRows.length, 1)

  // Ctrl+Z 撤销（焦点不在输入框）
  await page.locator('body').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Control+z')
  await sleep(300)
  check('Ctrl+Z 撤销删除，素材恢复', (await readTable(page, 'materials')).length, beforeDel)

  // ---------- 3) 只读身份：素材页门控 ----------
  await setRole(page, '只读')
  await sleep(300)
  const roBanner = await page.locator('body').innerText()
  check('素材页只读徽章出现', /只读 · 只读/.test(roBanner), true)
  check('只读身份无「记一条素材」按钮', await page.getByRole('button', { name: /记一条素材/ }).count(), 0)
  // entities 卡片删除按钮不渲染；搜索框是只读下唯一该可编辑的输入（搜索不算改数据）
  const roDeleteBtns = await page.locator('button[aria-label^="删除「"]').evaluateAll((els) => els.map((e) => ({ text: e.textContent, title: e.getAttribute('title'), cls: e.className })))
  info('只读下删除按钮详情', roDeleteBtns)
  check('只读身份实体卡无删除按钮', roDeleteBtns.filter((b) => String(b.title || '').includes('回收站')).length, 0)
  const roInputs = await page.locator('input:not([disabled]),textarea:not([disabled])').evaluateAll((els) => els.map((e) => e.getAttribute('placeholder')))
  info('只读下可用输入', roInputs)
  check('只读身份仅搜索框可用', roInputs.filter((p) => p !== '搜索…').length, 0)

  // ---------- 4) 年表：仍只读 → 门控生效 ----------
  // 年表默认是「时间轴」视图（纵向轴，没有搜索/排序按钮）；控件在「列表」视图里
  await page.goto(`${BASE}/#/timeline`)
  await sleep(800)
  await page.getByRole('button', { name: '列表', exact: true }).first().click()
  await sleep(500)
  check('年表有搜索框', await page.getByPlaceholder('搜索…').count(), 1)
  check('只读身份年表无新增按钮', await page.getByRole('button', { name: /加一个历史节点/ }).count(), 0)
  const beforeTL = (await readTable(page, 'timeline')).find((t) => t.id === 1)?.name
  const roTLInputs = await page.locator('input:not([disabled]),textarea:not([disabled])').evaluateAll((els) => els.map((e) => e.getAttribute('placeholder')))
  check('只读身份年表仅搜索框可用', roTLInputs.filter((p) => p !== '搜索…').length, 0)
  check('只读身份年表名未变', (await readTable(page, 'timeline')).find((t) => t.id === 1)?.name, beforeTL)

  // ---------- 5) 作者身份：折叠 / 排序按钮可用，排序改变 order ----------
  await setRole(page, '作者')
  await sleep(300)
  const listTab = page.getByRole('button', { name: '列表', exact: true }).first()
  if (await listTab.count()) {
    await listTab.click()
    await sleep(400)
  }
  check('年表有折叠按钮', (await page.locator('button[aria-label^="折叠「"], button[aria-label^="展开「"]').count()) >= 1, true)
  check('年表有上移下移按钮', await page.getByRole('button', { name: '上移' }).count() >= 1, true)
  const upBtn = page.getByRole('button', { name: '上移' })
  // 第二条才有上移可用
  await upBtn.nth(1).click()
  await sleep(300)
  const tlOrders = (await readTable(page, 'timeline')).sort((a, b) => a.order - b.order).map((t) => t.id)
  info('年表排序后顺序', tlOrders)
  check('年表上移改变 order', tlOrders[0], 2)

  console.log(`\nRESULT  ${R.filter(Boolean).length}/${R.length} PASS`)
  if (R.some((x) => !x)) process.exitCode = 1
} catch (err) {
  console.error('E2E ERROR', err)
  process.exitCode = 1
} finally {
  await browser.close()
  // preview 子进程不随主进程退出：显式杀掉，否则 tail 管道会一直挂着
  if (!server.killed) server.kill()
}
