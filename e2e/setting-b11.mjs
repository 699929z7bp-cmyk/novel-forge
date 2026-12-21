/**
 * 设定页 · 第 3 批回归（P1-8 / P1-9）。
 *
 * 两件事：
 *   1. guard 只回滚被拦的那一格：先改一个合法字段（还没落库），再改一个非法字段，
 *      合法字段不能跟着退回去
 *   2. 列表的 aria-activedescendant 跟着 ↓ 走，且指向真实存在、aria-selected 的 option
 *
 * 跑法：npm run test:e2e:setting:b11（先 npm run build）
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4193)
const BASE = `http://127.0.0.1:${PORT}`

if (!existsSync(path.join(root, 'dist', 'index.html'))) {
  console.error('dist/ 不存在，先跑 npm run build')
  process.exit(1)
}

const { chromium } = await import('playwright')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const server = spawn(
  process.execPath,
  [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
  { cwd: root, stdio: 'ignore' },
)
for (let i = 0; i < 80; i++) {
  try {
    if ((await fetch(BASE)).ok) break
  } catch {
    await sleep(250)
  }
}
process.on('exit', () => !server.killed && server.kill())

const fail = []
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : `  （应为 ${JSON.stringify(expected)}）`}`)
  if (!ok) fail.push(name)
}
const note = (name, actual) => console.log(`INFO  ${name}: ${JSON.stringify(actual)}`)

const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })

async function open() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 } })
  await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await page.evaluate(async () => {
    localStorage.setItem('nf:theme', 'light')
    localStorage.setItem('nf:sync-token', 's-fake-token')
    localStorage.setItem('nf:active-role', '作者')
    localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
    await new Promise((res) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => {
        const db = r.result
        const now = Date.now()
        const tx = db.transaction(['projects', 'terms', 'factions'], 'readwrite')
        tx.objectStore('projects').put({
          id: 1, gid: crypto.randomUUID(), title: '第3批回归', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '',
          channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
          startDate: '2026-01-01', createdAt: now, updatedAt: now,
        })
        for (let i = 1; i <= 6; i++) {
          tx.objectStore('terms').put({
            id: i, gid: crypto.randomUUID(), projectId: 1, name: `词条${i}`, type: '概念', definition: `第 ${i} 条`,
            aliases: [], note: '', createdAt: now, updatedAt: now,
          })
        }
        const fac = (id, name) => ({
          id, gid: crypto.randomUUID(), projectId: 1, name, type: '门派', ideology: '', stance: '',
          allies: [], enemies: [], note: '', revealVolume: 1, order: id, createdAt: now, updatedAt: now,
        })
        tx.objectStore('factions').put(fac(1, '甲宗'))
        tx.objectStore('factions').put(fac(2, '乙宗'))
        tx.oncomplete = res
      }
    })
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await enterWorkbench(page)
  return { ctx, page, errors }
}

const row1 = (page) =>
  page.evaluate(
    () =>
      new Promise((res) => {
        const r = indexedDB.open('novel-forge')
        r.onsuccess = () => {
          const req = r.result.transaction('factions').objectStore('factions').get(1)
          req.onsuccess = () => res({ name: req.result?.name ?? null, ideology: req.result?.ideology ?? null })
        }
      }),
  )

/* ---------------- 1. P1-9：设列表读屏属性 ---------------- */
{
  const { ctx, page, errors } = await open()
  await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('名词表')}`, { waitUntil: 'domcontentloaded' })
  await page.locator('[role="listbox"]').first().waitFor({ timeout: 15000 })
  await sleep(900)

  const box = page.locator('[role="listbox"]').first()
  await box.focus()
  await sleep(200)
  const ad0 = await box.getAttribute('aria-activedescendant')
  await page.keyboard.press('ArrowDown')
  await sleep(300)
  const ad1 = await box.getAttribute('aria-activedescendant')
  await page.keyboard.press('ArrowDown')
  await sleep(300)
  const ad2 = await box.getAttribute('aria-activedescendant')
  note('aria-activedescendant 三次取值', [ad0, ad1, ad2])

  check('设定列表有 aria-activedescendant', Boolean(ad1), true)
  check('按 ↓ 之后指向的条目变了', ad0 !== ad1 && ad1 !== ad2, true)
  check('指向的 option 真的在 DOM 里', (await page.locator(`#${ad2}`).count()), 1)
  check('指向的 option 就是 aria-selected 的那一个', await page.locator(`#${ad2}`).getAttribute('aria-selected'), 'true')
  check('P1-9：无页面异常', errors, [])
  await ctx.close()
}

/* ---------------- 2. P1-8：guard 只回滚该字段 ---------------- */
{
  const { ctx, page, errors } = await open()
  await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('势力')}`, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-row-id="1"]').waitFor({ timeout: 15000 })
  await sleep(700)
  await page.locator('[data-row-id="1"]').click()
  await sleep(500)

  const idea = page.locator('[data-setting-field="ideology"]')
  const nameIn = page.locator('[data-setting-field="name"]')
  check('详情里能改「理念 / 目标」', await idea.count(), 1)

  // 先合法改一处（350ms 防抖还没落库），紧接着把名字改成已存在的「乙宗」→ 被 guard 拦
  await idea.fill('甲宗其实是做生意的')
  await nameIn.fill('乙宗')
  await sleep(900)

  const toastText = await page.evaluate(() => document.body.innerText)
  check('非法改名有明确提示', /已经在势力表里了/.test(toastText), true)
  check('被拦的那一格退回原值（不是留着「乙宗」）', await nameIn.inputValue(), '甲宗')
  check('同一次编辑里已改的合法字段没被一起抹掉', await idea.inputValue(), '甲宗其实是做生意的')
  const db = await row1(page)
  note('落库后第 1 条势力', db)
  check('库里名字仍是被拦前的「甲宗」', db.name, '甲宗')
  check('库里理念保留合法改动', db.ideology, '甲宗其实是做生意的')
  check('P1-8：无页面异常', errors, [])
  await ctx.close()
}

await browser.close()
server.kill()

console.log(fail.length ? `\n${fail.length} 条未通过：${fail.join(' / ')}` : '\n全部通过')
process.exit(fail.length ? 1 : 0)
