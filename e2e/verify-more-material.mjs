/**
 * 素材 → 年表 / 伏笔簿 冒烟（0.1.83：两个界面接上同一条「取素材」）。
 *
 * 和人物卡同一条折叠条（RowMaterial），但两页的接入姿势不一样，正是要验的：
 *   1. 年表走 EntityList 的 rowAside 插槽 —— 零新增机制，只传两个属性；
 *   2. 伏笔簿是自绘卡片（自带 draft + 350ms 防抖落库），只能手接：
 *      label 挂 data-field、卡片根节点挂 onFocusCapture、insert 走 insertIntoField（原生 setter + input 事件）。
 *
 * 只验库、不验观感：断言直接读 IndexedDB timeline.detail / foreshadows.content / note。
 *
 * 跑法：先 npm run build，再 node e2e/verify-more-material.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_MM_ST ?? 4531)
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

/** 读库里某张表的全部行：界面看着变了不算数，库里变了才算 */
const readTable = (page, table) =>
  page.evaluate(
    (t) =>
      new Promise((resolve) => {
        const r = indexedDB.open('novel-forge')
        r.onsuccess = () => {
          const db = r.result
          const q = db.transaction([t], 'readonly').objectStore(t).getAll()
          q.onsuccess = () => resolve(q.result ?? [])
          q.onerror = () => resolve([])
        }
        r.onerror = () => resolve([])
      }),
    table,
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
        const tx = db.transaction(['projects', 'timeline', 'foreshadows'], 'readwrite')
        tx.objectStore('projects').put({
          id: 1, gid: crypto.randomUUID(), title: '年表伏笔取素材', genreGroup: '玄幻',
          subGenres: ['东方玄幻'], tags: [], pitch: '', channel: '男频免费',
          targetWords: 500000, chapterWords: 2000, dailyWords: 4000, createdAt: now, updatedAt: now,
        })
        tx.objectStore('timeline').put({
          id: 1, gid: crypto.randomUUID(), projectId: 1, order: 1,
          name: '灵气初现', when: '二十年前', detail: '', effect: '', chapter: null,
          createdAt: now, updatedAt: now,
        })
        tx.objectStore('foreshadows').put({
          id: 1, gid: crypto.randomUUID(), projectId: 1, plantChapter: 1,
          content: '陈默的报修单上多了 721 户', planChapter: 18, resolved: false, note: '',
          createdAt: now, updatedAt: now,
        })
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => resolve(false)
      }
    })
  })
  await sleep(400)
  await page.reload()
  await enterWorkbench(page)

  /* ---------------- 年表 ---------------- */
  await page.goto(`${BASE}/#/timeline`)
  /* 年表默认开在「时间轴」视图，清单（EntityList）在「列表」里 */
  await page.getByRole('button', { name: '列表', exact: true }).first().waitFor({ timeout: 25000 })
  await page.getByRole('button', { name: '列表', exact: true }).first().click()
  /* 批次 B 起年表列表默认收起：先展开第一张，取素材条与字段才在 DOM 里 */
  await page.getByRole('button', { name: /^展开「/ }).first().click()
  await sleep(300)
  await page.locator('[data-testid="tlmat-toggle"]').first().waitFor({ timeout: 25000 })
  await sleep(600)
  const tl = page.locator('[data-testid="tlmat-toggle"]').first()
  check('年表卡片底部有「取素材」条', await page.locator('[data-testid="tlmat-toggle"]').count(), 1)
  check('年表：默认收起', await tl.getAttribute('data-open'), '0')
  has('年表：没点字段时提示先点一格', await tl.innerText(), '先点一下要填的那一格')

  await page.locator('[data-field="detail"] textarea').first().click()
  await sleep(300)
  has('年表：点「发生了什么」后写明插到它末尾', await tl.innerText(), '插到「发生了什么」末尾')

  await tl.click()
  const tlCount = page.locator('[data-testid="tlmat-lib-count"]')
  await tlCount.waitFor({ timeout: 25000 })
  has('年表：计数行写明全库 6,083 条', await tlCount.innerText(), '全库 6,083 条')

  await page.locator('input[aria-label="搜素材"]').fill('灵气')
  await sleep(900)
  const tlIns = page.locator('[data-testid="tlmat-insert"]')
  check('年表：搜「灵气」有命中', (await tlIns.count()) > 0, true)

  const tBefore = await readTable(page, 'timeline')
  check('年表：插入前 detail 是空的', String(tBefore?.[0]?.detail ?? ''), '')
  await tlIns.first().click()
  await sleep(1500)
  const t1 = await readTable(page, 'timeline')
  const d1 = String(t1?.[0]?.detail ?? '')
  check('年表：库里 detail 变长了（真落盘）', d1.length > 0, true)
  check('年表：插进去的块不带出处行', /^【[^】]{0,40}】\n/.test(d1), false)
  check('年表：首次插入不留前导空行', /^\s/.test(d1), false)

  await tlIns.first().click()
  await sleep(1500)
  const t2 = await readTable(page, 'timeline')
  const d2 = String(t2?.[0]?.detail ?? '')
  has('年表：两段之间用空行隔开', d2, '\n\n')
  check('年表：没有三行以上空行', /\n{3,}/.test(d2), false)

  /* EntityList 给每个字段都挂了 data-field（含数字格）：数字格判为 other → clear，防误插 */
  await page.locator('[data-field="detail"] textarea').first().click()
  await sleep(200)
  await page.locator('[data-field="order"] input').first().click()
  await sleep(300)
  has('年表：点数字格（顺序）后目标清空，不会被骗去插数字', await tl.innerText(), '先点一下要填的那一格')

  /* ---------------- 伏笔簿 ---------------- */
  await page.goto(`${BASE}/#/foreshadows`)
  await page.getByRole('button', { name: /陈默的报修单/ }).first().waitFor({ timeout: 25000 })
  await page.getByRole('button', { name: /陈默的报修单/ }).first().click()
  await sleep(600)
  const fs = page.locator('[data-testid="fsmat-toggle"]').first()
  check('伏笔卡底部有「取素材」条', await page.locator('[data-testid="fsmat-toggle"]').count(), 1)
  check('伏笔：默认收起', await fs.getAttribute('data-open'), '0')
  has('伏笔：没点字段时提示先点一格', await fs.innerText(), '先点一下要填的那一格')

  await page.locator('[data-field="content"] textarea').first().click()
  await sleep(300)
  has('伏笔：点「这条伏笔是什么」后写明插到它末尾', await fs.innerText(), '插到「这条伏笔是什么」末尾')

  await fs.click()
  const fsCount = page.locator('[data-testid="fsmat-lib-count"]')
  await fsCount.waitFor({ timeout: 25000 })
  has('伏笔：计数行写明全库 6,083 条', await fsCount.innerText(), '全库 6,083 条')

  await page.locator('input[aria-label="搜素材"]').fill('身世')
  await sleep(900)
  const fsIns = page.locator('[data-testid="fsmat-insert"]')
  check('伏笔：搜「身世」有命中', (await fsIns.count()) > 0, true)

  const fBefore = await readTable(page, 'foreshadows')
  const c0 = String(fBefore?.[0]?.content ?? '')
  await fsIns.first().click()
  await sleep(1800)
  const f1 = await readTable(page, 'foreshadows')
  const c1 = String(f1?.[0]?.content ?? '')
  check('伏笔：库里 content 变长了（走原生 setter + input 事件）', c1.length > c0.length, true)
  check('伏笔：原文还在（追加不覆盖）', c1.startsWith('陈默的报修单上多了 721 户'), true)
  has('伏笔：原文与素材之间有空行', c1, '\n\n')

  /* 换到「回收思路」再插一次：证明目标真的跟着点走 */
  await page.locator('[data-field="note"] textarea').first().click()
  await sleep(300)
  has('伏笔：改点「回收思路」后目标跟着换', await fs.innerText(), '插到「回收思路」末尾')
  await fsIns.first().click()
  await sleep(1800)
  const f2 = await readTable(page, 'foreshadows')
  const n2 = String(f2?.[0]?.note ?? '')
  check('伏笔：库里 note 也落盘了', n2.length > 0, true)
  check('伏笔：note 里没有灌进 content 的原文', n2.includes('陈默的报修单上多了 721 户'), false)

  /* 数字格（埋在第几章）没有 data-field：keep */
  await page.locator('[data-field="note"] textarea').first().click()
  await sleep(200)
  await page.locator('input[type="number"]').first().click()
  await sleep(300)
  has('伏笔：点数字格不清目标', await fs.innerText(), '插到「回收思路」末尾')

  /* 刷新后还在 */
  await page.reload()
  await sleep(1200)
  const t3 = await readTable(page, 'timeline')
  const f3 = await readTable(page, 'foreshadows')
  check('刷新后年表 detail 还在', String(t3?.[0]?.detail ?? ''), d2)
  check('刷新后伏笔 content 还在', String(f3?.[0]?.content ?? ''), c1)
  check('刷新后伏笔 note 还在', String(f3?.[0]?.note ?? ''), n2)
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
