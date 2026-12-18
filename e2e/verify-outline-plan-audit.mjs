/**
 * 大纲 / 细纲界面审查（2026-12-18）P0 修复的真机冒烟。
 *
 * 覆盖：
 *   1) 首屏骨架态就注册的 flusher：改一格后立刻 pagehide，改动必须落库（修复前 TDZ 静默丢）
 *   2) 覆盖导入两步确认：第一次只 arm 不写库；第二次才覆盖，旧章进回收站且可撤销
 *
 * 跑法：先 npm run build，再 node e2e/verify-outline-plan-audit.mjs
 * 独立端口 4211，避免和别的 e2e 脚本抢 preview。
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync } from 'node:fs'
import { enterWorkbench } from './enter.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_OP_PORT ?? 4211)
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
// 直接跑 dev server：多会话共工作区时不必等别的会话把 dist 构建完
const server = spawn(process.execPath, [viteBin, '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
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

/** 只清本项目相关表，保留库结构 */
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
    const need = ['projects', 'chapters', 'volumes', 'characters', 'trash', 'snapshots']
    const clear = need.filter((t) => names.includes(t))
    const tx = db.transaction(clear, 'readwrite')
    for (const t of clear) tx.objectStore(t).clear()
    tx.objectStore('projects').put({
      id: 1, gid: crypto.randomUUID(), title: '两页审查冒烟', genreGroup: '玄幻', subGenres: [],
      tags: [], pitch: '', channel: '男频免费', chapterWords: 2000,
      targetWords: 100000, dailyWords: 0, stockWords: 0, startDate: '',
      createdAt: now, updatedAt: now,
    })
    for (const i of [1, 2]) tx.objectStore('chapters').put({
      id: i, gid: crypto.randomUUID(), projectId: 1, index: i, title: `第 ${i} 章`,
      goal: '', conflict: '', hookType: '', pleasureType: '', characterIds: [], tags: [],
      sideLine: '', viewpoint: '', wordTarget: 2000, content: '', status: 'draft',
      storyDay: null, createdAt: now, updatedAt: now,
    })
    tx.oncomplete = () => res({ ok: true })
    tx.onerror = () => res({ ok: false, error: String(tx.error) })
  }
  r.onerror = () => res({ ok: false, error: String(r.error) })
}))

const readStore = (page, store) => page.evaluate((name) => new Promise((res) => {
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const q = r.result.transaction(name, 'readonly').objectStore(name).getAll()
    q.onsuccess = () => res(q.result || [])
    q.onerror = () => res([])
  }
}), store)

const gotoChapters = async (page) => {
  await page.goto(`${BASE}/#/chapters`, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await enterWorkbench(page)
  // 进入工作台的默认落地页是总览；路由被它带跑时再强制回细纲一次
  if (!(await page.locator('input[aria-label="第 1 章 标题"]').count())) {
    await page.evaluate(() => { window.location.hash = '#/chapters' })
  }
  await page.waitForSelector('input[aria-label="第 1 章 标题"]', { timeout: 30000 })
}

try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e?.stack || String(e)))
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await seed(page)
  await gotoChapters(page)

  // ① 首屏骨架态注册的 flusher 必须能落库：改标题 → 立刻 pagehide
  await page.evaluate(() => {
    const el = document.querySelector('input[aria-label="第 1 章 标题"]')
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    setter.call(el, '改过的标题')
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.focus()
    el.blur() // onBlur 把改动塞进 pending（20ms 防抖）
    window.dispatchEvent(new Event('pagehide')) // 不等 20ms，直接触发兜底
  })
  await sleep(500)
  const ch1 = (await readStore(page, 'chapters')).find((c) => c.id === 1)
  check('P0-1 骨架态 flusher 把最后一格改动落库', ch1?.title, '改过的标题')

  // ② 覆盖导入两步确认（多会话共工作区时 dev server 可能被别人的保存触发 HMR，重试三次）
  // 先确保弹窗打开（若上一次残留已开就不重复点）
  if (!(await page.locator('textarea[placeholder*="报修单"]').count())) {
    await page.getByRole('button', { name: '批量粘贴' }).click()
  }
  const ta = page.locator('textarea[placeholder*="报修单"]')
  // 受控 textarea：fill 未必触发 React onChange，用原生 setter + input 事件确保状态同步
  await page.evaluate(() => {
    const el = document.querySelector('textarea[placeholder*="报修单"]')
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
    setter.call(el, '新章|新目标|新冲突|危机|打脸|陈默|2000')
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
  let importBtn = page.getByRole('button', { name: '导入', exact: true })
  for (let attempt = 0; attempt < 3; attempt++) {
    await sleep(300)
    if (await importBtn.isEnabled()) break
    info('导入预览未就绪', {
      attempt: attempt + 1,
      textareaValue: await ta.inputValue().catch(() => null),
      previewText: await page.getByText(/解析出 \d+ 章/).allInnerTexts().catch(() => []),
    })
  }
  await page.getByRole('button', { name: '覆盖现有章' }).click()
  await importBtn.click()
  await sleep(200)
  check('P0-2 第一次点导入只 arm 不写库', (await readStore(page, 'chapters')).length, 2)
  const confirmBtn = page.getByRole('button', { name: '再点一次确认覆盖导入', exact: true })
  check('P0-2 按钮变为二次确认文案', await confirmBtn.innerText(), '再点一次确认覆盖导入')
  await confirmBtn.click()
  await sleep(500)
  const after = await readStore(page, 'chapters')
  check('P0-2 第二次点导入才覆盖', after.length, 1)
  check('P0-2 旧章进回收站留底', (await readStore(page, 'trash')).length, 2)
  const undo = page.getByRole('button', { name: /↩ 撤销/ })
  check('P0-2 覆盖导入进撤销栈', await undo.count(), 1)
  await undo.click()
  await sleep(500)
  const restored = await readStore(page, 'chapters')
  check('P0-2 撤销后旧章逐条回来', restored.length, 2)
  check('P0-2 撤销后旧章标题保持', restored.map((c) => c.title).sort(), ['改过的标题', '第 2 章'])
  check('P0-2 撤销后回收站留底清空', (await readStore(page, 'trash')).length, 0)
  check('无未捕获运行时异常', errors, [])
  info('结论', R.every(Boolean) ? '全部通过' : '存在失败项')
} catch (e) {
  console.error('FAIL  脚本异常:', e)
  R.push(false)
} finally {
  await browser.close()
  server.kill()
}

process.exit(R.length && R.every(Boolean) ? 0 : 1)
