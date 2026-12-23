/**
 * 选题「四环 + 准入」与方向「五支柱」的真机冒烟（P0 · 作战室第一批）。
 *
 * 验四件事：
 * 1. 四环滑块 → 总分与准入徽章同步；79 分不准入、80 分且证据齐才准入；
 * 2. 扫榜表加行、避雷勾选会改准入判定；刷新后四环分数仍在（落的是 v28 新表）；
 * 3. 五支柱 17 项里 4 项派生：只填 4 个新字段，定调就 75%、受众 100%、整体 35%；
 * 4. 全程无未捕获异常。
 *
 * 跑法：先 npm run build，再 node e2e/verify-setup-pillars.mjs
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync } from 'node:fs'
import { enterWorkbench } from './enter.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_SP_ST ?? 4330)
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
const near = (n, a, e) => {
  const ok = String(a).trim() === String(e).trim()
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}: ${JSON.stringify(a)}${ok ? '' : ` (应为 ${JSON.stringify(e)})`}`)
  R.push(ok)
}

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
        const tx = db.transaction(['projects', 'benchmarks'], 'readwrite')
        tx.objectStore('projects').put({
          id: 1,
          gid: crypto.randomUUID(),
          title: '四环冒烟',
          genreGroup: '玄幻',
          subGenres: ['东方玄幻'],
          tags: ['升级流', '热血', '系统'],
          pitch: '一个被逐出宗门的废柴，靠替人修剑修出剑心',
          channel: '男频免费',
          targetWords: 1000000,
          chapterWords: 2000,
          dailyWords: 6000,
          createdAt: now,
          updatedAt: now,
        })
        const bm = (id, book) => ({
          id,
          gid: crypto.randomUUID(),
          projectId: 1,
          title: book,
          author: '',
          channel: '男频免费',
          genre: '玄幻',
          hot: 0,
          tags: [],
          note: '',
          firstOrder: id,
          createdAt: now,
          updatedAt: now,
        })
        tx.objectStore('benchmarks').put(bm(1, '对标甲'))
        tx.objectStore('benchmarks').put(bm(2, '对标乙'))
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => resolve(false)
      }
      r.onerror = () => resolve(false)
    })
  })
  await sleep(500)
  await page.reload()
  await enterWorkbench(page)

  /* ---------- 选题页：四环 ---------- */
  await page.goto(`${BASE}/#/setup`)
  await page.waitForSelector('#sec-market', { timeout: 20000 })
  const total = page.locator('[data-testid="topic-total"]')
  const verdict = page.locator('[data-testid="topic-verdict"]')
  near('空态四环总分 0', await total.innerText(), '0')
  check('空态徽章提示还差 80 分', (await verdict.innerText()).includes('还差 80 分'), true)

  const ring = (label) => page.locator(`input[aria-label="${label} 评分"]`)
  await ring('题材').fill('20')
  await ring('卖点').fill('20')
  await ring('竞争').fill('20')
  await sleep(200)
  near('三环 60 分', await total.innerText(), '60')
  check('60 分仍提示差 20 分', (await verdict.innerText()).includes('还差 20 分'), true)

  await ring('合规').fill('19')
  await sleep(200)
  near('79 分（差 1 分）', await total.innerText(), '79')
  check('79 分不准入且提示差 1 分', (await verdict.innerText()).includes('还差 1 分'), true)

  await ring('合规').fill('20')
  await sleep(250)
  near('80 分', await total.innerText(), '80')
  check('80 分但证据未齐：不再提示差多少分', (await verdict.innerText()).includes('分数够了'), true)

  /* ---------- 扫榜 / 避雷 ---------- */
  const addScan = page.getByRole('button', { name: '加一条' })
  for (let i = 0; i < 3; i++) {
    await addScan.click()
    await page.locator(`input[aria-label="扫榜第 ${i + 1} 条 书名"]`).fill(`榜单书${i + 1}`)
  }
  await sleep(250)
  const gateText = await page.locator('ul[aria-label="准入五项"]').innerText()
  check('扫榜 3 条已满足', /扫榜 ≥ 3 条（当前 3）/.test(gateText), true)
  check('对标 2 本（复用对标表）已满足', /对标书 ≥ 2 本（当前 2）/.test(gateText), true)
  check('卖点字数已满足', /一句话卖点 ≥ 15 字/.test(gateText), true)
  check('避雷未勾时判定未满足', /已识别避雷 ≥ 1 条（当前 0）/.test(gateText), true)

  await page.getByRole('button', { name: '开局拖沓', exact: true }).click()
  await sleep(300)
  const gateText2 = await page.locator('ul[aria-label="准入五项"]').innerText()
  check('勾一条避雷后五项齐', /已识别避雷 ≥ 1 条（当前 1）/.test(gateText2), true)
  check('准入徽章出现', (await verdict.innerText()).includes('准入'), true)

  /* ---------- 刷新持久化 ---------- */
  await page.reload()
  await page.waitForSelector('#sec-market', { timeout: 20000 })
  near('刷新后四环仍是 80', await page.locator('[data-testid="topic-total"]').innerText(), '80')
  near('刷新后扫榜仍是 3 条', await page.locator('input[aria-label="扫榜第 3 条 书名"]').inputValue(), '榜单书3')
  check('刷新后避雷仍是 1 条', await page.getByRole('button', { name: '开局拖沓', exact: true }).getAttribute('aria-pressed'), 'true')

  /* ---------- 方向页：五支柱 ---------- */
  await page.goto(`${BASE}/#/direction`)
  await page.waitForSelector('#sec-pillars', { timeout: 20000 })
  const overall = page.locator('[data-testid="pillar-overall"]')
  const corePct = page.locator('[data-testid="pillar-core-pct"]')
  // 作品类型由项目行派生，空书也算 1 项：定调 25% / 5 根 = 5%
  near('空五支柱整体 5%（类型派生自项目）', await overall.innerText(), '5%')
  check('定调支柱缺 4 项', (await page.locator('[data-testid="pillar-core"]').innerText()).includes('定调一句话'), true)

  // 只填核心的三项（一句话定位是派生项，本次不填，留 25% 缺口）
  await page.locator('input[aria-label="五支柱 定调 主题母题"]').fill('不肯认命')
  await page.locator('textarea[aria-label="五支柱 定调 一句话简介"]').fill('一个废柴替人修剑，修出自己的剑心。')
  await sleep(700)
  near('定调 2 新填 + 类型派生 = 75%', await corePct.innerText(), '75%')

  await page.locator('input[aria-label="五支柱 受众 目标年龄"]').fill('18-24')
  await page.locator('input[aria-label="五支柱 受众 读者偏好"]').fill('爽感 + 打脸')
  await page.locator('input[aria-label="五支柱 受众 付费意愿"]').fill('愿意订阅')
  await page.locator('input[aria-label="五支柱 受众 主阵地平台"]').fill('番茄')
  await sleep(800)
  near('受众 100%', await page.locator('[data-testid="pillar-audience-pct"]').innerText(), '100%')
  near('整体 (75+100)/5 = 35%', await overall.innerText(), '35%')
  check('门槛句点出定调还缺什么', (await page.locator('[data-testid="pillar-gate"]').innerText()).includes('定调还缺'), true)

  /* ---------- 刷新后五支柱不丢 ---------- */
  await page.reload()
  await page.goto(`${BASE}/#/direction`)
  await page.waitForSelector('#sec-pillars', { timeout: 20000 })
  near('刷新后整体仍 35%', await page.locator('[data-testid="pillar-overall"]').innerText(), '35%')
  near('刷新后主题母题仍在', await page.locator('input[aria-label="五支柱 定调 主题母题"]').inputValue(), '不肯认命')

  /** 总览的「写作」区默认收起：点开标题才渲染卡片；展开状态会存进 pref，第二次进来就已展开 */
  const openWriting = async () => {
    for (let i = 0; i < 3; i++) {
      if (await page.locator('[data-testid="ov-topic-score"]').isVisible().catch(() => false)) return
      const head = page.getByRole('button', { name: /写作/ }).first()
      await head.click({ timeout: 8000 }).catch((e) => console.log('click fail', String(e).slice(0, 80)))
      await sleep(500)
    }
  }

  /* ---------- 总览：立项体检三格 + ① 阶段跟着准入走 ---------- */
  await page.goto(`${BASE}/#/overview`)
  await openWriting()
  await page.waitForSelector('[data-testid="ov-topic-score"]', { timeout: 25000 })
  const scoreTile = await page.locator('[data-testid="ov-topic-score"]').innerText()
  check('总览四环总分 80', scoreTile.includes('80'), true)
  check('总览显示已准入', scoreTile.includes('已准入'), true)
  const pillarTile = await page.locator('[data-testid="ov-pillars"]').innerText()
  check('总览五支柱 35%', pillarTile.includes('35'), true)
  check('① 完成时阶段值仍是题材 · 频道', (await page.getByText('玄幻 · 男频免费').count()) > 0, true)

  // 把题材环拉回 0：四环 60 分，准入立刻失效，总览与 ① 一起改口
  await page.goto(`${BASE}/#/setup`)
  await page.waitForSelector('#sec-market', { timeout: 20000 })
  await page.locator('input[aria-label="题材 评分"]').fill('0')
  await sleep(700)
  await page.goto(`${BASE}/#/overview`)
  await openWriting()
  await page.waitForSelector('[data-testid="ov-topic-score"]', { timeout: 25000 })
  check('四环掉回 60 后总览改说未准入', (await page.locator('[data-testid="ov-topic-score"]').innerText()).includes('未准入'), true)
  check('① 的阶段值改说证据缺口 4/5', (await page.getByText('证据 4/5').count()) > 0, true)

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
// preview 子进程会抱住事件循环，必须显式杀掉再退，否则 gate 会挂在这一步
server.kill()
await sleep(300)
process.exit(p === R.length ? 0 : 1)
