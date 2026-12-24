/**
 * 素材 → 设定页 冒烟（0.1.81：设定详情里「取素材」插到刚碰过的那一格）。
 *
 * 为什么要有这一条：设定页的字段是**受控组件**，值住在 React state 里。
 * 直接把文本塞进 DOM，下一次重渲染就被 state 覆盖回去 —— 界面上看着插了，刷新就没了。
 * 所以这里不验「界面看起来变了」，只验**库里的那一行**变了。
 *
 * 验十二件事：
 * 1. 设定页详情区有「取素材」条，默认收起；
 * 2. 收起时不挂载搜索框（不该一进设定页就拉全库）；
 * 3. 还没点任何字段时，条上写「先点一下要填的那一格」；
 * 4. 点 content 那格之后，条上变成「插到「内容」末尾」；
 * 5. 展开后索引载入，计数行写明全库 6,083 条；
 * 6. 搜「地理」有命中；
 * 7. 点插入后，**库里** worldDims 的 content 变长；
 * 8. 插进去的块不以出处行【分类 · 框架】开头；
 * 9. 再插一条：两段之间用空行隔开，不粘成一段；
 * 10. 点「维度」下拉（非文本字段）后，目标回到「先点一下」—— 不拿上一次的字段硬插；
 * 11. 刷新后再读库，内容还在（真落盘，不只是草稿）；
 * 12. 全程无未捕获异常。
 *
 * 跑法：先 npm run build，再 node e2e/verify-setting-material.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_SM_ST ?? 4511)
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

if (!existsSync(path.join(root, 'dist', 'index.html'))) {
  console.error('dist/ 不存在，先跑 npm run build')
  process.exit(1)
}

const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(
  process.execPath,
  [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
  { cwd: root, stdio: 'ignore' },
)
process.on('exit', () => {
  if (!server.killed) server.kill()
})
let up = false
for (let i = 0; i < 80; i++) {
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

const { chromium } = await import('playwright')
const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })
const R = []
const check = (n, a, e) => {
  const ok = JSON.stringify(a) === JSON.stringify(e)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}: ${JSON.stringify(a)}${ok ? '' : ` (应为 ${JSON.stringify(e)})`}`)
  R.push(ok)
}
const has = (n, s, needle) => check(n, String(s).includes(needle), true)
const hasNot = (n, s, needle) => check(n, String(s).includes(needle), false)

/** 直接读库里的世界观维度，绕开「界面看起来改了」这种假绿 */
const readWorld = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        const r = indexedDB.open('novel-forge')
        r.onsuccess = () => {
          const db = r.result
          const q = db.transaction(['worldDims'], 'readonly').objectStore('worldDims').getAll()
          q.onsuccess = () => resolve(q.result ?? [])
          q.onerror = () => resolve([])
        }
        r.onerror = () => resolve([])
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
        const tx = db.transaction(['projects', 'worldDims'], 'readwrite')
        tx.objectStore('projects').put({
          id: 1,
          gid: crypto.randomUUID(),
          title: '设定取素材冒烟',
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
        tx.objectStore('worldDims').put({
          id: 1,
          gid: crypto.randomUUID(),
          projectId: 1,
          dimension: '地理',
          content: '',
          revealVolume: null,
          order: 1,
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

  await page.goto(`${BASE}/#/setting?tab=世界观`)
  await page.locator('[role="listbox"] [role="option"]').first().waitFor({ timeout: 25000 })

  const toggle = page.locator('[data-testid="set-mat-toggle"]')
  check('详情区有「取素材」条', await toggle.count(), 1)
  check('默认收起', await toggle.first().getAttribute('aria-expanded'), 'false')
  check('收起时不挂载搜索框', await page.locator('input[aria-label="搜素材"]').count(), 0)
  has('还没点字段时提示「先点一下要填的那一格」', await toggle.first().innerText(), '先点一下要填的那一格')

  /* 点中那一行，再点 content 字段 */
  await page.locator('[role="listbox"] [role="option"]').first().click()
  await sleep(400)
  const content = page.locator('[data-setting-field="content"]').last()
  await content.waitFor({ timeout: 15000 })
  await content.click()
  await sleep(300)
  has('点过 content 后条上写明插到「内容」末尾', await toggle.first().innerText(), '插到「内容」末尾')

  /* 展开 → 索引 → 搜 */
  await toggle.first().click()
  const countLine = page.locator('[data-testid="setmat-lib-count"]')
  await countLine.waitFor({ timeout: 25000 })
  has('计数行写明全库 6,083 条', await countLine.innerText(), '全库 6,083 条')
  await page.locator('input[aria-label="搜素材"]').fill('地理')
  await sleep(700)
  const insertBtns = page.locator('[data-testid="setmat-insert"]')
  check('搜「地理」有命中', (await insertBtns.count()) > 0, true)

  /* 第一次插入：空字段直接写 */
  const before = await readWorld(page)
  check('插入前 content 是空的', String(before?.[0]?.content ?? ''), '')
  await insertBtns.first().click()
  await sleep(1400)
  const a1 = await readWorld(page)
  const c1 = String(a1?.[0]?.content ?? '')
  check('库里的 content 变长了（真落盘，不是只改了草稿）', c1.length > 0, true)
  check('插进去的块不以出处行开头', /^【[^】]{0,40}】\n/.test(c1), false)
  check('空字段首次插入不留前导空行', /^\s/.test(c1), false)

  /* 第二次插入：两段之间要有空行 */
  await insertBtns.first().click()
  await sleep(1400)
  const a2 = await readWorld(page)
  const c2 = String(a2?.[0]?.content ?? '')
  check('第二次插入后内容继续变长', c2.length > c1.length, true)
  has('两段之间用空行隔开', c2, '\n\n')
  check('没有连成三行以上空行', /\n{3,}/.test(c2), false)

  /* 非文本字段：点了「维度」下拉之后不该继续拿 content 硬插 */
  await page.locator('[data-setting-field="dimension"]').last().click()
  await sleep(300)
  has('点下拉后目标回到「先点一下」', await toggle.first().innerText(), '先点一下要填的那一格')

  /* 刷新后还在 */
  await page.reload()
  await sleep(1200)
  const again = await readWorld(page)
  check('刷新后 content 还在', String(again?.[0]?.content ?? ''), c2)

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
