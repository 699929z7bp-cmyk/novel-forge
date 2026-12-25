/**
 * 关系方向语义冒烟（0.1.86）。
 *
 * 要证的是「有向的三类关系，读出来不会反」：
 *   1. 关系行下面那行小字：师徒 / 暗恋 会写「方向：沈砚是周岚的师父」，盟友不写；
 *   2. 人物档案里的线自动补上对方视角那半句（in 行读「沈砚是他的师父」，不是干巴巴一个类型）；
 *   3. 谱系图只给有向的边画箭头，对称的边没有箭头 —— 画了就是谎称有方向；
 *   4. 改类型的那一下，小字跟着变（不刷新、不保存也能看见）。
 *
 * 跑法：先 npm run build，再 node e2e/verify-rel-direction.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_RD_ST ?? 4536)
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
        const tx = db.transaction(['projects', 'characters', 'relations'], 'readwrite')
        tx.objectStore('projects').put({
          id: 1,
          gid: crypto.randomUUID(),
          title: '方向冒烟',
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
        const common = {
          projectId: 1,
          aliases: [],
          personality: '',
          appearance: '',
          background: '',
          faction: '',
          catchphrase: '',
          keepsake: '',
          firstChapter: null,
          createdAt: now,
          updatedAt: now,
        }
        ch.put({ ...common, id: 1, name: '沈砚', role: '主角', tier: '主角', want: '替师门翻案', obstacle: '证人都死了', relationCurve: '从利用到并肩', arc: '冷面复仇者 → 愿意为人挡刀' })
        ch.put({ ...common, id: 2, name: '周岚', role: '主要对手', tier: '配角', want: '守住掌门的位子', obstacle: '长老不服' })
        ch.put({ ...common, id: 3, name: '老周', role: '助力者', tier: '小配角', personality: '话少' })
        const rel = tx.objectStore('relations')
        // 有向：沈砚 是 周岚 的师父
        rel.put({ id: 1, projectId: 1, fromId: 1, toId: 2, type: '师徒', note: '拜师那天下了雪', sinceChapter: 3, createdAt: now, updatedAt: now })
        // 对称：互为盟友
        rel.put({ id: 2, projectId: 1, fromId: 1, toId: 3, type: '盟友', note: '', sinceChapter: 2, createdAt: now, updatedAt: now })
        // 有向、反向：周岚 暗恋 沈砚（在沈砚档案里是 in）
        rel.put({ id: 3, projectId: 1, fromId: 2, toId: 1, type: '暗恋', note: '从没见过面，只凭一封署名信', sinceChapter: null, createdAt: now, updatedAt: now })
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => resolve(false)
      }
    })
  })
  await sleep(400)
  await page.reload()
  await enterWorkbench(page)
  await page.goto(`${BASE}/#/characters`)
  await page.reload()
  await page.waitForFunction(() => /人物档案/.test(document.body.textContent ?? ''), { timeout: 20000 })
  await page.locator('#nf-char-1').waitFor({ timeout: 20000 })
  await sleep(1000)

  /* ① 关系行下面那行小字：有向的才写 */
  const dirs = page.locator('[data-testid="nf-rel-dir"]')
  check('三条关系里只有两条有向提示', await dirs.count(), 2)
  const dirTexts = (await dirs.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim())
  check('师徒写「方向：沈砚是周岚的师父」', dirTexts[0], '方向：沈砚是周岚的师父')
  check('暗恋写「方向：周岚暗恋沈砚」', dirTexts[1], '方向：周岚暗恋沈砚')
  check(
    '对称类型不给方向小字（不刷噪音）',
    /互为盟友|方向：沈砚是老周/.test(await page.locator('#nf-sec-relations').innerText()),
    false,
  )

  /* ② 图上只给有向的边画箭头 */
  const dirEdges = await page.locator('[data-testid="nf-rel-graph"] [data-dir="1"]').count()
  const symEdges = await page.locator('[data-testid="nf-rel-graph"] [data-dir="0"]').count()
  check('图上有向边 2 条', dirEdges, 2)
  check('图上对称边 1 条（没有箭头）', symEdges, 1)
  const arrows = await page.locator('[data-testid="nf-rel-graph"] line[marker-end], [data-testid="nf-rel-graph"] path[marker-end]').count()
  check('箭头只挂在有向边上', arrows, 2)
  const markers = await page.locator('[data-testid="nf-rel-graph"] marker').count()
  check('箭头 marker 已定义（普通 + 高亮两个）', markers, 3)

  /* ③ 档案弹窗：对方视角那半句自动补上 */
  await page.locator('#nf-char-1 [data-testid="nf-char-tier"]').first().click()
  const dlg = page.locator('[role="dialog"][aria-label="编辑人物档案"]')
  await dlg.waitFor({ timeout: 15000 })
  const rows = (await dlg.locator('[data-testid="nf-link-row"]').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim())
  check('沈砚档案里有 3 条线', rows.length, 3)
  const rowOf = (needle) => rows.find((t) => t.includes(needle)) ?? ''
  has('师徒 out 行读「他是周岚的师父」', rowOf('他 → 周岚'), '他是周岚的师父')
  has('盟友 out 行读「互为盟友」', rowOf('他 → 老周'), '互为盟友')
  has('暗恋 in 行读「周岚暗恋他」', rowOf('周岚 → 他'), '周岚暗恋他')
  check('三条线都带方向读法', await dlg.locator('[data-testid="nf-link-dir"]').count(), 3)
  await dlg.getByRole('button', { name: '关闭' }).first().click()
  await sleep(500)

  /* ④ 换到对方档案：同一行反过来读 */
  await page.locator('#nf-char-2 [data-testid="nf-char-tier"]').first().click()
  const dlg2 = page.locator('[role="dialog"][aria-label="编辑人物档案"]')
  await dlg2.waitFor({ timeout: 15000 })
  const rows2 = (await dlg2.locator('[data-testid="nf-link-row"]').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim())
  has('周岚档案里同一条读「沈砚是他的师父」', rows2.find((t) => t.includes('沈砚 → 他')) ?? '', '沈砚是他的师父')
  has('周岚自己的暗恋读「他暗恋沈砚」', rows2.find((t) => t.includes('他 → 沈砚')) ?? '', '他暗恋沈砚')
  await dlg2.getByRole('button', { name: '关闭' }).first().click()
  await sleep(500)

  /* ⑤ 改类型的那一下：小字跟着变，不用保存。图要等 350ms 防抖写库后才重排，多等一会儿 */
  const allyType = page.locator('[data-testid="nf-rel-type"]').nth(1)
  await allyType.selectOption('师徒')
  await sleep(1300)
  const dirsNow = page.locator('[data-testid="nf-rel-dir"]')
  check('把盟友改成师徒后，有向提示变 3 条', await dirsNow.count(), 3)
  const t3 = (await dirsNow.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim())
  has('新改的那行读「方向：沈砚是老周的师父」', t3.join(' | '), '方向：沈砚是老周的师父')
  const dirEdgesNow = await page.locator('[data-testid="nf-rel-graph"] [data-dir="1"]').count()
  check('图上的箭头跟着变成 3 条', dirEdgesNow, 3)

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

