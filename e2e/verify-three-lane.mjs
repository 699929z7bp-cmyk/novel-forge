/**
 * 三线对照冒烟（0.1.87）。
 *
 * 要证的是「三条线真的摆到了同一条轴上，而且没占位的地方没瞎画」：
 *   1. 结论句挑欠账最多的卷说，数字对得上；
 *   2. 卷带 4 条、年表点 8 个、伏笔区间 8 条 —— 三条线都在；
 *   3. 伏笔是**一条一行**（top 各不相同）。上一版挤在一行，8 条糊成一条灰带；
 *   4. 年表标签该省的省：8 个点里只有 4 个写字（间距 <8% 的只留点）；
 *   5. 缺一头的伏笔不上轴，只在「摆不上轴」那行报数；
 *   6. 960 视口不横向溢出。
 *
 * 跑法：先 npm run build，再 node e2e/verify-three-lane.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_TL_E2E ?? 4538)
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
const has = (n, s, needle) => {
  const ok = String(s).includes(needle)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}: ${String(s).slice(0, 60)}`)
  R.push(ok)
}
const hasNot = (n, s, needle) => {
  const ok = !String(s).includes(needle)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}: ${String(s).slice(0, 60)}`)
  R.push(ok)
}

try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))

  await page.goto(BASE)
  await page.evaluate(async () => {
    localStorage.setItem('nf:theme', 'light')
    localStorage.setItem('nf:sync-token', 'e2e')
    localStorage.setItem('nf:active-role', '作者')
    localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
    await new Promise((resolve) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => {
        const db = r.result
        const now = Date.now()
        const tx = db.transaction(['projects', 'volumes', 'timeline', 'foreshadows', 'chapters'], 'readwrite')
        tx.objectStore('projects').put({
          id: 1,
          gid: crypto.randomUUID(),
          title: '三线冒烟',
          genreGroup: '玄幻',
          subGenres: ['东方玄幻'],
          tags: [],
          pitch: '',
          channel: '男频免费',
          targetWords: 1200000,
          chapterWords: 3000,
          dailyWords: 4000,
          createdAt: now,
          updatedAt: now,
        })
        const vols = tx.objectStore('volumes')
        ;[
          [1, '入山', 1, 30],
          [2, '试剑', 31, 60],
          [3, '问鼎', 61, 90],
          [4, '', 91, 120],
        ].forEach(([index, title, from, to], i) => {
          vols.put({
            id: i + 1,
            projectId: 1,
            index,
            order: index,
            title,
            goal: '',
            conflict: '',
            climax: '',
            hook: '',
            fromChapter: from,
            toChapter: to,
            sideLines: '',
            status: '规划中',
            tags: [],
            note: '',
            storyDayFrom: null,
            storyDayTo: null,
            createdAt: now,
            updatedAt: now,
          })
        })
        const tl = tx.objectStore('timeline')
        ;[
          [1, '玄门被屠', '二十年前', 5],
          [2, '沈砚入山', '三年前', 12],
          [3, '第一次问剑', '春分', 18],
          [4, '旧案卷宗现世', '同年夏', 33],
          [5, '裴照反水', '同年秋', 35],
          [6, '周岚受印', '入冬', 55],
          [7, '归墟门开', '次年', 62],
          [8, '旧案昭雪', '次年春', 88],
        ].forEach(([order, name, when, chapter]) => {
          tl.put({ id: order, projectId: 1, order, name, when, chapter, detail: '', effect: '', createdAt: now, updatedAt: now })
        })
        const fs = tx.objectStore('foreshadows')
        ;[
          [3, 22, false, null],
          [8, 75, false, null],
          [15, 88, false, null],
          [20, 28, true, 27],
          [31, 45, true, 42],
          [33, 33, false, null],
          [40, 62, false, null],
          [50, 58, false, null],
          [null, 70, false, null],
          [60, null, false, null],
        ].forEach(([plant, plan, resolved, resolvedChapter], i) => {
          fs.put({
            id: i + 1,
            projectId: 1,
            plantChapter: plant,
            planChapter: plan,
            resolved,
            resolvedChapter,
            content: `伏笔${i + 1}`,
            note: '',
            createdAt: now,
            updatedAt: now,
          })
        })
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => resolve(false)
      }
    })
  })
  await sleep(400)
  await page.reload()
  await enterWorkbench(page)
  await page.goto(`${BASE}/#/outline`)
  await page.reload()
  await page.waitForFunction(() => /三线对照/.test(document.body.textContent ?? ''), { timeout: 20000 })
  await page.locator('[data-testid="nf-lane-axis"]').waitFor({ timeout: 20000 })
  await sleep(1000)

  /* ① 结论句：挑欠账最多的卷说 */
  const head = (await page.locator('[data-testid="nf-lane-head"]').innerText()).replace(/\s+/g, ' ').trim()
  check('结论句 = 卷 1 埋 4 收 2、欠 2', head, '卷 1 埋了 4 条，本卷只收 2 条 —— 有 2 条要在后面的卷里收。')

  /* ② 刻度：从 1 到 120 */
  const ticks = (await page.locator('[data-testid="nf-lane-axis"] span').allInnerTexts()).map((t) => t.trim())
  check('轴刻度 5 个', ticks.length, 5)
  check('轴从第 1 章起', ticks[0], '1')
  check('轴到第 120 章止', ticks[ticks.length - 1], '120')

  /* ③ 三条线都在 */
  check('卷带 4 条', await page.locator('[data-testid="nf-lane-vol"] > div').count(), 4)
  check('年表点 8 个', await page.locator('[data-testid="nf-lane-pin"] [data-flashback]').count(), 8)
  check('伏笔区间 8 条（另外 2 条缺一头不上轴）', await page.locator('[data-testid="nf-lane-fs"] [data-state]').count(), 8)

  /* ④ 伏笔一条一行：8 条的 top 两两不同 —— 挤在一行时这张图读不出跨度 */
  const tops = await page.locator('[data-testid="nf-lane-fs"] [data-state]').evaluateAll((els) =>
    els.map((e) => Math.round(e.getBoundingClientRect().top)),
  )
  check('8 条伏笔各占一行（top 互不相同）', new Set(tops).size, 8)

  /* ⑤ 年表标签该省的省：8 个点里只有 4 个写字 */
  const pinLabels = await page
    .locator('[data-testid="nf-lane-pin"] span:not([data-flashback])')
    .evaluateAll((els) => els.filter((e) => e.className.includes('whitespace-nowrap')).length)
  check('年表只给 4 个点写名字（33/35 太近，只留点）', pinLabels, 4)

  /* ⑥ 账表：4 卷，卷 1 带欠账标（C6 起默认折叠，先点开） */
  const ledgerOpen = page.locator('[data-testid="nf-lane-ledger"] > summary')
  await ledgerOpen.click()
  await sleep(300)
  const ledger = await page.locator('[data-testid="nf-lane-ledger"] > div > div').count()
  check('账表 4 卷', ledger, 4)
  const ledgerText = (await page.locator('[data-testid="nf-lane-ledger"]').innerText()).replace(/\s+/g, ' ')
  has('卷 1 标了欠账', ledgerText, '欠 2 到后面收')
  has('卷 3 埋 0 但收了 4 条（收的是前面埋的）', ledgerText, '卷 3 埋 0 收 4')
  hasNot('账表不再重复章区间（区间只在卷带与配比条 tooltip）', ledgerText, '61–90 章')

  /* ⑦ 缺一头的伏笔只在「摆不上轴」报数，不画进线里 */
  const off = (await page.locator('[data-testid="nf-lane-off"]').innerText()).replace(/\s+/g, ' ').trim()
  has('摆不上轴：1 条没记埋设章', off, '1 条伏笔没记埋设章')
  has('摆不上轴：1 条没定回收章', off, '1 条伏笔没定回收章')
  hasNot('轴外的东西没有混进伏笔泳道', await page.locator('[data-testid="nf-lane-fs"]').innerText(), '（埋在哪还没记）')

  /* ⑧ 960 视口不横向溢出，三条线仍在 */
  await page.setViewportSize({ width: 960, height: 900 })
  await sleep(600)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  check('960 横向不溢出', overflow, 0)
  check('960 卷带仍是 4 条', await page.locator('[data-testid="nf-lane-vol"] > div').count(), 4)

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
