/**
 * 素材 → 细纲 冒烟（把「搜得到」变成「规划这一章时就能用上」）。
 *
 * 正文页解决的是「写到一半缺一句景物」，细纲页解决的是「规划这一章缺一个具体桥段」——
 * 这是作者一天里点开次数最多的两个地方，素材必须都能就地落字，不能只在一处能用。
 *
 * 验这几件事：
 * 1. 细纲编辑弹窗里有「取素材」，默认收起（不白付 1.1MB 索引）；
 * 2. 展开后索引自动载入，计数行写明全库 6,083 条；
 * 3. 搜「退婚」有命中，每条带「插入」；
 * 4. 插到「本章目标」的光标处：前文保留、不带出处行、光标落在块末；
 * 5. 切到「核心冲突」再插，落在冲突字段而不是目标字段；
 * 6. 保存后表格里就能看到插进去的正文（不是只改了草稿）；
 * 7. 全程无未捕获异常。
 *
 * 跑法：先 npm run build，再 node e2e/verify-plan-material.mjs
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync } from 'node:fs'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_PM_ST ?? 4385)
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

const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })
const R = []
const check = (n, a, e) => {
  const ok = JSON.stringify(a) === JSON.stringify(e)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}: ${JSON.stringify(a)}${ok ? '' : ` (应为 ${JSON.stringify(e)})`}`)
  R.push(ok)
}
const has = (n, s, needle) => check(n, String(s).includes(needle), true)

const GOAL_SEED = '让他先在山门外站到天亮，等一个不会来的人。'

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
        const tx = db.transaction(['projects', 'chapters'], 'readwrite')
        tx.objectStore('projects').put({
          id: 1,
          gid: crypto.randomUUID(),
          title: '细纲取素材冒烟',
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
          title: '第 1 章 雪夜',
          goal: '',
          conflict: '',
          hookType: '',
          pleasureType: '',
          characterIds: [],
          wordTarget: 2000,
          content: '',
          status: 'draft',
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

  /* ---------- 打开细纲页 → 第一行的「展开写目标」 ---------- */
  await page.goto(`${BASE}/#/chapters`)
  // ⤢ 按钮已撤（批次 F）：双击第一行的目标格
  const goalCell = page.getByLabel('第 1 章 本章目标').first()
  await goalCell.waitFor({ timeout: 25000 })
  await goalCell.dblclick()
  await sleep(500)

  const dlg = page.locator('[role="dialog"]')
  check('细纲编辑弹窗打开', await dlg.count(), 1)
  const toggle = dlg.locator('[data-testid="plan-mat-toggle"]')
  check('弹窗里有「取素材」入口', await toggle.count(), 1)
  check('取素材默认收起（不白付索引）', await toggle.getAttribute('aria-expanded'), 'false')
  check('收起时不挂载搜索面板', await dlg.locator('[data-testid="planmat-lib-count"]').count(), 0)
  has('标题旁写明插到哪个字段', await dlg.innerText(), '本章目标')

  /* ---------- 展开 → 索引自动载入 ---------- */
  await toggle.click()
  await sleep(200)
  check('展开后 aria-expanded 为 true', await toggle.getAttribute('aria-expanded'), 'true')
  const countLine = dlg.locator('[data-testid="planmat-lib-count"]')
  await countLine.waitFor({ timeout: 25000 })
  const countText = await countLine.innerText()
  check('计数行写明全库 6,083 条', /全库\s*6,083\s*条/.test(countText), true)
  check('计数行写明 104 万字', /104\s*万字/.test(countText), true)

  /* ---------- 搜「退婚」 ---------- */
  await dlg.locator('input[aria-label="搜素材"]').fill('退婚')
  await sleep(600)
  const insertBtns = dlg.locator('[data-testid="planmat-insert"]')
  check('搜「退婚」有命中', (await insertBtns.count()) > 0, true)

  /* ---------- 插到「本章目标」的光标处 ---------- */
  const goal = dlg.locator('textarea[aria-label="本章目标"]')
  await goal.fill(GOAL_SEED)
  const caret = 9
  await page.evaluate(
    ({ c }) => {
      const el = document.querySelector('textarea[aria-label="本章目标"]')
      el.focus()
      el.setSelectionRange(c, c)
    },
    { c: caret },
  )
  await sleep(200)
  const beforeGoal = await goal.inputValue()
  await insertBtns.first().click()
  await sleep(900)
  const afterGoal = await goal.inputValue()

  check('插入后目标字段变长', afterGoal.length > beforeGoal.length, true)
  check('插入点前原文原样保留', afterGoal.slice(0, caret) === beforeGoal.slice(0, caret), true)
  check('插入点后原文被推到后面', afterGoal.endsWith(beforeGoal.slice(caret)), true)
  check('插入点前补了换行（没和上一段黏住）', afterGoal[caret] === '\n', true)
  check('插入块不以出处行【分类 · 框架】开头', !/^【[^】]{0,40}】\n/.test(afterGoal.slice(caret + 1)), true)
  const block = afterGoal.slice(caret + 1, afterGoal.length - (beforeGoal.length - caret))
  check('插入的块至少两段（细纲要的是可展开的桥段）', block.split('\n').length >= 2, true)
  check('插入块里没有空行', !/\n\s*\n/.test(block), true)
  const caretAfter = await page.evaluate(() => {
    const el = document.querySelector('textarea[aria-label="本章目标"]')
    return el.selectionStart
  })
  check('插入后光标落在块末（接着写不用自己找）', caretAfter > caret + 5, true)
  has('插入后给了提示（提示词骨架要改写）', await page.locator('body').innerText(), '已插入')

  /* ---------- 切到「核心冲突」：插入要落到那个字段 ---------- */
  const conflict = dlg.locator('textarea[aria-label="核心冲突"]')
  await conflict.fill('他和守门人对上。')
  await conflict.click()
  await page.evaluate(() => {
    const el = document.querySelector('textarea[aria-label="核心冲突"]')
    el.focus()
    el.setSelectionRange(0, 0)
  })
  await sleep(300)
  has('标题提示跟着切到「核心冲突」', await dlg.innerText(), '核心冲突')
  const goalBeforeConf = await goal.inputValue()
  const confBefore = await conflict.inputValue()
  await insertBtns.first().click()
  await sleep(900)
  const confAfter = await conflict.inputValue()
  check('插入落到核心冲突字段', confAfter.length > confBefore.length, true)
  check('目标字段没被再动一次', await goal.inputValue(), goalBeforeConf)
  check('核心冲突里插在开头（原文被推到后面）', confAfter.endsWith(confBefore), true)

  /* ---------- 保存 → 表格里能看到 ---------- */
  await dlg.getByRole('button', { name: '保存' }).click()
  await sleep(800)
  check('保存后弹窗关闭', await page.locator('[role="dialog"]').count(), 0)

  /* 表格里 goal 是输入框，innerText 读不到值；重开一次弹窗读回来，证明真的落了库 */
  await page.getByLabel('第 1 章 本章目标').first().dblclick()
  await sleep(600)
  const reopened = await page.locator('textarea[aria-label="本章目标"]').inputValue()
  check('保存后重开弹窗，目标里还是插进去的正文（落库了）', reopened.includes('退婚'), true)
  check('重开后取素材仍是收起态（不每次开弹窗都拉索引）', await page.locator('[data-testid="plan-mat-toggle"]').getAttribute('aria-expanded'), 'false')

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
