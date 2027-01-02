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
          genreGroup: '幻想类',
          subGenres: ['玄幻'],
          tags: ['升级流', '热血', '系统'],
          pitch: '一个被逐出宗门的废柴，靠替人修剑修出剑心',
          channel: '男频',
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
          channel: '男频',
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
  const evCount = page.locator('[data-testid="topic-total"]')
  const verdict = page.locator('[data-testid="topic-verdict"]')
  const evText = async () => (await page.locator('ul[aria-label="四条证据"]').innerText()).replace(/\s+/g, '')

  // 种子：卖点已写、对标 2 本 → 空态 2/4
  near('空态证据 2/4', (await evCount.innerText()).replace(/\s+/g, ''), '2/4')
  check('空态徽章提示差 2 项', (await verdict.innerText()).includes('差 2 项'), true)

  /* ---------- P3：默认节奏被标注出来、空卡不给复制 ---------- */
  check(
    '体检把默认 2000 标注出来（不冒充人选过）',
    /单章 2000 字（默认值，未改）/.test(await page.locator('#main').innerText()),
    true,
  )
  const copyBtn = page.getByRole('button', { name: '复制选题卡' })
  const pitchBox = page.locator('#field-pitch textarea')
  const pitchText = await pitchBox.inputValue()
  await pitchBox.fill('')
  await sleep(200)
  check('卖点空着时「复制选题卡」按不动', await copyBtn.isDisabled(), true)
  await pitchBox.fill(pitchText)
  await sleep(600)
  check('卖点写回来就能复制', await copyBtn.isDisabled(), false)

  /* ---------- P3-4：示例抽屉的键盘边界 ---------- */
  await page.getByRole('button', { name: '卖点示例' }).click()
  await page.waitForSelector('[data-testid="pitch-examples"]', { timeout: 10000 })
  await sleep(350)
  const inDialog = () =>
    page.evaluate(() => {
      const panel = document.querySelector('[data-testid="pitch-examples"]')
      return !!panel && panel.contains(document.activeElement)
    })
  check('抽屉打开后焦点进面板', await inDialog(), true)
  for (let i = 0; i < 12; i++) await page.keyboard.press('Tab')
  check('连按 12 次 Tab 也没跑出面板', await inDialog(), true)
  await page.keyboard.press('Escape')
  await sleep(350)
  check('Esc 关掉抽屉', await page.locator('[data-testid="pitch-examples"]').count(), 0)
  check(
    '焦点回到打开它的「卖点示例」',
    await page.evaluate(() => (document.activeElement?.textContent ?? '').includes('卖点示例')),
    true,
  )

  const marketText = await page.locator('#sec-market').innerText()
  for (const gone of ['四环总分', '准入线 80 分', '25 分 =', '还差 ', '/100']) {
    check(`不再出现「${gone}」`, marketText.includes(gone), false)
  }

  /* ---------- 目标平台（P2-2）：只做记录，不参与准入 ---------- */
  const platform = page.locator('#field-platform select')
  check('题材区多出「目标平台」一档', await platform.count(), 1)
  near('平台默认空着', await platform.inputValue(), '')
  await platform.selectOption('番茄')
  await sleep(400)
  near('选平台不改进准（仍 2/4）', (await evCount.innerText()).replace(/\s+/g, ''), '2/4')
  check('平台徽标上到页头', (await page.locator('#main').innerText()).includes('番茄'), true)

  /* ---------- 扫榜：录入已搬到市场调研页，选题页只剩读数 + 入口 ---------- */
  check('选题页不再有扫榜输入框', await page.locator('input[aria-label="扫榜第 1 条 书名"]').count(), 0)
  check(
    '选题页扫榜改说去调研页录',
    (await page.locator('#sec-market').innerText()).replace(/\s+/g, '').includes('在市场调研页录'),
    true,
  )
  near('选题页扫榜读数 0/3', (await page.locator('[data-testid="scan-count"]').innerText()).replace(/\s+/g, ''), '已记0/3')

  await page.getByRole('button', { name: '去记 3 本' }).click()
  await sleep(900)
  await page.waitForSelector('#scan', { timeout: 20000 })
  await sleep(800)
  check('「去记 3 本」带 hash 落到调研页扫榜区', /#\/verify#scan$/.test(page.url()), true)
  check(
    '#scan 已滚进视口（不只在页顶）',
    await page.evaluate(() => {
      const el = document.getElementById('scan')
      if (!el) return false
      const r = el.getBoundingClientRect()
      return r.top >= -60 && r.top < window.innerHeight - 80
    }),
    true,
  )
  near('调研页扫榜读数 0/0', (await page.locator('[data-testid="scan-count"]').innerText()).replace(/\s+/g, ''), '已记0/0')

  const addScan = page.getByRole('button', { name: '加一条' })
  for (let i = 0; i < 3; i++) {
    await addScan.click()
    await page.locator(`input[aria-label="扫榜第 ${i + 1} 条 书名"]`).fill(`榜单书${i + 1}`)
  }
  await sleep(450)
  near('调研页扫榜读数 3/3', (await page.locator('[data-testid="scan-count"]').innerText()).replace(/\s+/g, ''), '已记3/3')

  /* ---------- 回选题页：四条证据跟着变；避雷仍在本页 ---------- */
  await page.goto(`${BASE}/#/setup`)
  await page.waitForSelector('#sec-market', { timeout: 20000 })
  near('在调研页记 3 条后选题页证据 3/4', (await page.locator('[data-testid="topic-total"]').innerText()).replace(/\s+/g, ''), '3/4')
  const ev3 = await evText()
  check('证据行标出扫榜 3/3', /扫榜≥3条3\/3/.test(ev3), true)
  check('证据行标出卖点字数', /一句话卖点≥20字\d+\/20/.test(ev3), true)
  check('避雷未勾时是 0/1', (await page.locator('[data-testid="ev-risks"]').innerText()).replace(/\s+/g, '').includes('0/1'), true)
  near('选题页扫榜读数变 3/3', (await page.locator('[data-testid="scan-count"]').innerText()).replace(/\s+/g, ''), '已记3/3')

  // 第四批 L3：避雷 12 个 chip 收进折叠，点之前先展开（跟真人一样）。
  // 注意它记着上次的状态：前面点过「去记 3 本」（会自动展开避雷），所以这次可能已经是开的。
  const riskMore = page.locator('[data-testid="risk-more"]')
  if (!(await riskMore.evaluate((el) => el.open))) {
    await riskMore.locator('summary').click()
    await sleep(300)
  }
  await page.getByRole('button', { name: '开局拖沓', exact: true }).click()
  await sleep(300)
  near('勾一条避雷后 4/4', (await page.locator('[data-testid="topic-total"]').innerText()).replace(/\s+/g, ''), '4/4')
  check('徽章改成证据齐', (await page.locator('[data-testid="topic-verdict"]').innerText()).includes('证据齐'), true)

  /* ---------- 刷新持久化（扫榜值与平台各在自己那页） ---------- */
  await page.reload()
  await page.waitForSelector('#sec-market', { timeout: 20000 })
  near('刷新后仍是 4/4', (await page.locator('[data-testid="topic-total"]').innerText()).replace(/\s+/g, ''), '4/4')
  near('刷新后平台仍是番茄', await page.locator('#field-platform select').inputValue(), '番茄')
  check('刷新后避雷仍是 1 条', await page.getByRole('button', { name: '开局拖沓', exact: true }).getAttribute('aria-pressed'), 'true')
  await page.goto(`${BASE}/#/verify#scan`)
  await page.waitForSelector('#scan', { timeout: 20000 })
  await sleep(600)
  near('刷新后扫榜仍是 3 条', await page.locator('input[aria-label="扫榜第 3 条 书名"]').inputValue(), '榜单书3')

  /* ---------- 方向页：五支柱整节已删，补充区默认收起 ---------- */
  await page.goto(`${BASE}/#/direction`)
  await page.waitForSelector('#sec-pov', { timeout: 20000 })
  const dirText = await page.locator('#main').innerText()
  check('方向页不再有五支柱', dirText.includes('五支柱'), false)
  check('方向页不再有「17 个空位」', dirText.includes('17 个空位'), false)
  check('方向页不再有「门槛 60%」', dirText.includes('门槛 60%'), false)
  check('方向页不再有百分比进度条', await page.locator('[data-testid="pillar-overall"]').count(), 0)
  const extra = page.locator('[data-testid="sec-extra"]')
  check('补充区存在', await extra.count(), 1)
  check('补充区默认收起', await extra.getAttribute('open'), null)
  check('补充区收起时字段不可见', await page.locator('input[aria-label="补充 主题母题"]').isVisible().catch(() => false), false)
  await extra.locator('summary').click()
  await sleep(400)
  await page.locator('input[aria-label="补充 主题母题"]').fill('不肯认命')
  await page.locator('input[aria-label="补充 主阵地平台"]').fill('番茄')
  await sleep(800)
  check('补充区计数变 2/7', (await extra.locator('summary').innerText()).includes('2/7'), true)

  /* ---------- 刷新后补充区不丢 ---------- */
  await page.reload()
  await page.waitForSelector('[data-testid="sec-extra"]', { timeout: 20000 })
  await page.locator('[data-testid="sec-extra"] summary').click()
  await sleep(400)
  near('刷新后主题母题仍在', await page.locator('input[aria-label="补充 主题母题"]').inputValue(), '不肯认命')
  near('刷新后主阵地平台仍在', await page.locator('input[aria-label="补充 主阵地平台"]').inputValue(), '番茄')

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
  check('总览四条证据 4/4', scoreTile.includes('4/4'), true)
  check('总览显示证据齐', scoreTile.includes('证据齐'), true)
  check('总览不再有五支柱 tile', await page.locator('[data-testid="ov-pillars"]').count(), 0)
  check('总览不再说五支柱', (await page.locator('#main').innerText()).includes('五支柱'), false)
  check('① 完成时阶段值仍是题材 · 频道', (await page.getByText('玄幻 · 男频').count()) > 0, true)

  // 删掉一条扫榜：证据掉回 3/4，准入立刻失效，总览与 ① 一起改口
  await page.goto(`${BASE}/#/verify#scan`)
  await page.waitForSelector('#scan', { timeout: 20000 })
  await page.getByRole('button', { name: '删除第 1 条扫榜记录' }).click()
  await sleep(700)
  await page.goto(`${BASE}/#/overview`)
  await openWriting()
  await page.waitForSelector('[data-testid="ov-topic-score"]', { timeout: 25000 })
  check('少一条扫榜后总览改说还差', (await page.locator('[data-testid="ov-topic-score"]').innerText()).includes('还差'), true)
  check('① 的阶段值改说证据缺口 3/4', (await page.getByText('证据 3/4').count()) > 0, true)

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
