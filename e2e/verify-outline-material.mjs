/**
 * 素材 → 大纲 冒烟（第三处入口：分卷大纲的四件事）。
 *
 * 卷纲最缺的不是文笔，是「这一卷打什么、高潮摆哪」；库里那批三幕 / 起承转合 / 30 个节拍
 * 正是这一类。所以卷卡底部要有「取素材」，且必须能指定落到四件事里的哪一件。
 *
 * 验七件事：
 * 1. 卷卡底部有「取素材」，默认收起；
 * 2. 展开后索引自动载入，计数行写明全库 6,083 条；
 * 3. 搜「三幕」有命中；
 * 4. 选「卷末高潮」后，标题改成「插到「卷末高潮」末尾」；
 * 5. 插入后**库里**的 climax 变长、且不以出处行开头（走 EntityList 的草稿→落盘通道）；
 * 6. 同一张卡的 goal 没被顺手改掉（只动选中的那一件）；
 * 7. 刷新页面后值还在，全程无未捕获异常。
 *
 * 跑法：先 npm run build，再 node e2e/verify-outline-material.mjs
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync } from 'node:fs'
import { enterWorkbench } from './enter.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_OM_ST ?? 4401)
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
const has = (n, s, needle) => check(n, String(s).includes(needle), true)

/** 直接从库里读这一卷，绕开「界面看起来改了」这种假绿 */
const readVol = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        const r = indexedDB.open('novel-forge')
        r.onsuccess = () => {
          const db = r.result
          const tx = db.transaction(['volumes'], 'readonly')
          const q = tx.objectStore('volumes').get(1)
          q.onsuccess = () => resolve(q.result ?? null)
          q.onerror = () => resolve(null)
        }
        r.onerror = () => resolve(null)
      }),
  )

try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))

  await page.goto(BASE)
  await page.evaluate(async () => {
    localStorage.setItem('nf:sync-token', 'e2e')
    localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
    await new Promise((resolve) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => {
        const db = r.result
        const now = Date.now()
        const tx = db.transaction(['projects', 'volumes'], 'readwrite')
        tx.objectStore('projects').put({
          id: 1,
          gid: crypto.randomUUID(),
          title: '大纲取素材冒烟',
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
        tx.objectStore('volumes').put({
          id: 1,
          gid: crypto.randomUUID(),
          projectId: 1,
          index: 1,
          title: '第一卷 雪落山门',
          goal: '',
          conflict: '',
          climax: '',
          hook: '',
          status: '规划中',
          createdAt: now,
          updatedAt: now,
        })
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => resolve(false)
      }
      r.onerror = () => resolve(false)
    })
  })
  await sleep(400)
  await page.reload()
  await enterWorkbench(page)

  await page.goto(`${BASE}/#/outline`)
  // 批次 A：卷卡默认收起（12 卷一进来全展开要 12 屏），先展开第 1 卷再找底部可写区
  const expand = page.locator('#vol-1 button[aria-label^="展开"]').first()
  await expand.waitFor({ timeout: 25000 })
  await expand.click()
  await sleep(300)
  const toggle = page.locator('[data-testid="vol-mat-toggle"]')
  await toggle.first().waitFor({ timeout: 25000 })
  check('卷卡底部有「取素材」', await toggle.count(), 1)
  check('默认收起', await toggle.first().getAttribute('aria-expanded'), 'false')
  check('收起时不挂载搜索面板', await page.locator('[data-testid="volmat-lib-count"]').count(), 0)

  await toggle.first().click()
  await sleep(250)
  check('展开后 aria-expanded 为 true', await toggle.first().getAttribute('aria-expanded'), 'true')
  const countLine = page.locator('[data-testid="volmat-lib-count"]')
  await countLine.waitFor({ timeout: 25000 })
  const countText = await countLine.innerText()
  check('计数行写明全库 6,083 条', /全库\s*6,083\s*条/.test(countText), true)

  await page.locator('input[aria-label="搜素材"]').fill('三幕')
  await sleep(700)
  const insertBtns = page.locator('[data-testid="volmat-insert"]')
  check('搜「三幕」有命中', (await insertBtns.count()) > 0, true)

  /* 指定落到「卷末高潮」 */
  has('默认插到卷目标', await page.locator('body').innerText(), '插到「卷目标」末尾')
  await page.locator('[data-testid="vol-mat-field-climax"]').click()
  await sleep(250)
  check('点到哪个字段就亮哪个', await page.locator('[data-testid="vol-mat-field-climax"]').getAttribute('aria-pressed'), 'true')
  has('标题改成插到卷末高潮', await page.locator('body').innerText(), '插到「卷末高潮」末尾')

  const before = await readVol(page)
  check('插入前 climax 是空的', String(before?.climax ?? ''), '')
  await insertBtns.first().click()
  await sleep(1200)
  const after = await readVol(page)

  check('库里的 climax 变长了（真落盘，不是只改了草稿）', String(after?.climax ?? '').length > 0, true)
  check('插进去的块不以出处行【分类 · 框架】开头', !/^【[^】]{0,40}】\n/.test(String(after?.climax ?? '')), true)
  check('插进去的块里没有空行', !/\n\s*\n/.test(String(after?.climax ?? '')), true)
  check('同一张卡的 goal 没被顺手改掉', String(after?.goal ?? ''), '')

  /* 刷新后还在 */
  const climaxNow = String(after?.climax ?? '')
  await page.reload()
  await sleep(1200)
  const again = await readVol(page)
  check('刷新后 climax 还在', String(again?.climax ?? ''), climaxNow)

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
server.kill()
await sleep(300)
process.exit(p === R.length ? 0 : 1)
