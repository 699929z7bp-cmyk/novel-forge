/**
 * 关系区按类型分组冒烟（0.1.85）。
 *
 * 要证的是「线一多，列表自己长出结构」：
 *   1. 一页（10 条）装得下时不平铺加组头 —— 加组头只是噪音；
 *   2. 第 11 条起换成分组视图：组头一行一类，条数多的在前、同数按拼音；
 *   3. 默认只展开最大的那一组，其余收着；
 *   4. 组头说得出「几条没标章」，并且能一键全开 / 全收；
 *   5. 切到「师徒」（2 条）这种小样本时自己退回平铺 —— 分组不是死开关。
 *
 * 断言读 DOM 与读库，不看「像不像」。
 * 跑法：先 npm run build，再 node e2e/verify-rel-groups.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_RG_ST ?? 4534)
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

try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))

  await page.goto(BASE)
  // 5 个人、10 条线（两两不同对，避免重复判定掺进来）：对立 4 / 盟友 4 / 师徒 2
  await page.evaluate(async () => {
    localStorage.setItem('nf:sync-token', 'e2e')
    localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
    await new Promise((resolve) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => {
        const db = r.result
        const now = Date.now()
        const tx = db.transaction(['projects', 'characters', 'relations'], 'readwrite')
        tx.objectStore('projects').put({
          id: 1,
          gid: crypto.randomUUID(),
          title: '分组冒烟',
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
        const ch = tx.objectStore('characters')
        for (let i = 1; i <= 5; i++) {
          ch.put({
            id: i,
            projectId: 1,
            name: `人物${i}`,
            aliases: [],
            role: '助力者',
            tier: '小配角',
            personality: '沉默',
            want: '',
            obstacle: '',
            relationCurve: '',
            appearance: '',
            background: '',
            faction: '',
            catchphrase: '',
            keepsake: '',
            arc: '',
            firstChapter: null,
            createdAt: now,
            updatedAt: now,
          })
        }
        const pairs = [
          [1, 2],
          [1, 3],
          [1, 4],
          [1, 5],
          [2, 3],
          [2, 4],
          [2, 5],
          [3, 4],
          [3, 5],
          [4, 5],
        ]
        const rel = tx.objectStore('relations')
        pairs.forEach(([a, b], i) => {
          const type = i < 4 ? '对立' : i < 8 ? '盟友' : '师徒'
          rel.put({
            id: i + 1,
            projectId: 1,
            fromId: a,
            toId: b,
            type,
            note: `第${i + 1}对`,
            sinceChapter: i + 1,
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

  const openPage = async () => {
    await page.goto(`${BASE}/#/characters`)
    await page.reload()
    await page.waitForFunction(() => /人物档案/.test(document.body.textContent ?? ''), { timeout: 20000 })
    await sleep(1200)
  }
  await openPage()

  const heads = page.locator('[data-testid="nf-rel-group"]')
  const bodyRows = () => page.evaluate(() => document.querySelectorAll('[data-testid="nf-rel-group-body"] > *').length)
  const flatRows = () =>
    page.evaluate(() => {
      const box = document.querySelector('#nf-sec-relations div[class*="max-h-[42vh]"]')
      return box ? box.children.length : -1
    })

  /* ① 10 条：一页装得下，就不分组 */
  check('10 条关系时没有组头', await heads.count(), 0)
  check('10 条全部平铺出来', await flatRows(), 10)

  /* ② 补第 11 条（暗恋、没标章）：越过一页就分组 */
  await page.evaluate(async () => {
    await new Promise((resolve) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => {
        const db = r.result
        const now = Date.now()
        const tx = db.transaction(['relations'], 'readwrite')
        tx.objectStore('relations').put({
          id: 11,
          projectId: 1,
          fromId: 1,
          toId: 2,
          type: '暗恋',
          note: '一封信',
          sinceChapter: null,
          createdAt: now,
          updatedAt: now,
        })
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => resolve(false)
      }
    })
  })
  await openPage()
  check('11 条时按类型分成 4 组', await heads.count(), 4)
  const texts = (await heads.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim())
  has('第一条组头是「对立 4 条」', texts[0], '对立 4 条')
  has('同条数按拼音：盟友排在对立后面', texts[1], '盟友 4 条')
  has('第三条「师徒 2 条」', texts[2], '师徒 2 条')
  has('最后一条「暗恋 1 条」并标注没标章', texts[3], '暗恋 1 条')
  has('没标章的那组把话说出来', texts[3], '1 条未标章')

  /* ③ 默认只展开最大的那组 */
  check('最大那组默认展开', await heads.nth(0).getAttribute('aria-expanded'), 'true')
  check('第二组默认收着', await heads.nth(1).getAttribute('aria-expanded'), 'false')
  check('只排了展开组的 4 行', await bodyRows(), 4)

  /* ④ 一键全开 / 全收（按钮限定在关系区底栏，页面别处也有「全部展开」） */
  const footBar = page.locator('[data-testid="nf-rel-groups-foot"]')
  await footBar.getByRole('button', { name: '展开全部' }).click()
  await sleep(600)
  check('一键全开：11 行都在', await bodyRows(), 11)
  check('全开后按钮变成「收起全部」', await footBar.getByRole('button', { name: '收起全部' }).count(), 1)
  await footBar.getByRole('button', { name: '收起全部' }).click()
  await sleep(500)
  check('一键全收：一行不剩', await bodyRows(), 0)

  const foot = (await footBar.innerText()).replace(/\s+/g, ' ')
  has('底部写清总数与类数', foot, '共 11 条 · 4 类')

  /* ⑤ 切到小样本（师徒 2 条）：自己退回平铺，不是死开关 */
  await page.getByLabel('按关系类型筛选').selectOption('师徒')
  await sleep(700)
  check('筛到 2 条时组头消失', await heads.count(), 0)
  check('筛到 2 条时平铺 2 行', await flatRows(), 2)
  await page.getByRole('button', { name: '清除筛选' }).click()
  await sleep(600)
  check('清筛选后分组回来', await heads.count(), 4)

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
