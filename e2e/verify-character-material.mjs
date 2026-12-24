/**
 * 素材 → 人物卡 冒烟（0.1.82：人物卡底部「取素材」，插到刚碰过的那一格）。
 *
 * 和设定页同构，但有两处不同，也正是这里要验的：
 *   1. 目标跟踪搬到了 EntityList 的卡片里（设定页那套 keep / set / clear 判定共用一份）；
 *   2. 人物卡只放开 **textarea**：姓名 / 性格 / 口头禅都是单行格，塞整条素材会挤成一行跑马灯。
 *      所以点这些格要「清空目标」，而不是硬插。
 *
 * 只验库、不验观感：断言直接读 IndexedDB characters 行里的 background / personality。
 *
 * 跑法：先 npm run build，再 node e2e/verify-character-material.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_CM_ST ?? 4521)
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

/** 读库里的人物行：界面看起来变了不算数，这一行变了才算 */
const readChar = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        const r = indexedDB.open('novel-forge')
        r.onsuccess = () => {
          const db = r.result
          const q = db.transaction(['characters'], 'readonly').objectStore('characters').getAll()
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
        const tx = db.transaction(['projects', 'characters'], 'readwrite')
        tx.objectStore('projects').put({
          id: 1, gid: crypto.randomUUID(), title: '人物取素材冒烟', genreGroup: '玄幻',
          subGenres: ['东方玄幻'], tags: [], pitch: '', channel: '男频免费',
          targetWords: 500000, chapterWords: 2000, dailyWords: 4000, createdAt: now, updatedAt: now,
        })
        tx.objectStore('characters').put({
          id: 1, gid: crypto.randomUUID(), projectId: 1, name: '李剑', aliases: [],
          role: '助力者', appearance: '', personality: '', want: '守住剑冢', obstacle: '宗门逼他下山',
          background: '', relationCurve: '从疏远到托付后背', catchphrase: '', keepsake: '',
          faction: '', arc: '', firstChapter: null, createdAt: now, updatedAt: now,
        })
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => resolve(false)
      }
    })
  })
  await sleep(400)
  await page.reload()
  await enterWorkbench(page)
  await page.goto(`${BASE}/#/characters`)
  await page.getByRole('button', { name: /展开「李剑」/ }).first().waitFor({ timeout: 25000 })
  await page.getByRole('button', { name: /展开「李剑」/ }).first().click()
  await sleep(500)
  /* 字段分组默认只开「三件套」：背景小传 / 性格 / 别名分别在别的组里，先全部展开 */
  const groups = page.locator('[data-testid^="nf-group-"] button')
  const gn = await groups.count()
  for (let k = 0; k < gn; k++) {
    const b = groups.nth(k)
    if ((await b.getAttribute('aria-expanded')) === 'false') await b.click()
  }
  await sleep(400)

  const toggle = page.locator('[data-testid="rowmat-toggle"]').first()
  check('人物卡底部有「取素材」条', await toggle.count(), 1)
  check('默认收起', await toggle.first().getAttribute('data-open'), '0')
  check('收起时不挂载搜索框', await page.locator('input[aria-label="搜素材"]').count(), 0)
  has('还没点字段时提示「先点一下要填的那一格」', await toggle.first().innerText(), '先点一下要填的那一格')

  /* 点「背景小传」（textarea）→ 认到格子 */
  await page.locator('[data-field="background"] textarea').first().click()
  await sleep(300)
  has('点过背景小传后写明插到「背景小传」末尾', await toggle.first().innerText(), '插到「背景小传」末尾')

  await toggle.first().click()
  const countLine = page.locator('[data-testid="rowmat-lib-count"]')
  await countLine.waitFor({ timeout: 25000 })
  has('计数行写明全库 6,083 条', await countLine.innerText(), '全库 6,083 条')

  await page.locator('input[aria-label="搜素材"]').fill('身世')
  await sleep(800)
  const inserts = page.locator('[data-testid="rowmat-insert"]')
  check('搜「身世」有命中', (await inserts.count()) > 0, true)

  const before = await readChar(page)
  check('插入前 background 是空的', String(before?.[0]?.background ?? ''), '')
  await inserts.first().click()
  await sleep(1500)
  const a1 = await readChar(page)
  const bg1 = String(a1?.[0]?.background ?? '')
  check('库里 background 变长了（真落盘）', bg1.length > 0, true)
  check('插进去的块不以出处行开头', /^【[^】]{0,40}】\n/.test(bg1), false)
  check('首次插入不留前导空行', /^\s/.test(bg1), false)

  await inserts.first().click()
  await sleep(1500)
  const a2 = await readChar(page)
  const bg2 = String(a2?.[0]?.background ?? '')
  has('两段之间用空行隔开', bg2, '\n\n')
  check('没有连成三行以上空行', /\n{3,}/.test(bg2), false)

  /* 单行格与标签框：不该接整条素材，点了就把目标清掉 */
  await page.locator('[data-field="personality"] input').first().click()
  await sleep(300)
  has('点单行格「性格」后目标清空（不让整条素材挤成一行）', await toggle.first().innerText(), '先点一下要填的那一格')
  await page.locator('[data-field="aliases"] input').first().click()
  await sleep(300)
  has('点标签框「别名」后目标仍是空的', await toggle.first().innerText(), '先点一下要填的那一格')

  /* 刷新后还在 */
  await page.reload()
  await sleep(1200)
  const again = await readChar(page)
  check('刷新后 background 还在', String(again?.[0]?.background ?? ''), bg2)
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
