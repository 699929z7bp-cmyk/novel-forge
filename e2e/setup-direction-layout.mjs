/**
 * 选题 / 方向两页的版面与文案门禁（批次 A 起）。
 *
 * 批次 A 覆盖：
 * 1. 选题页空态不摆三个「—」和 0/7 圆环；
 * 2. 删掉的三段软件说明（三步引导、页头长说明、术语表）在任何宽度都不出现；
 * 3. 页头描述一句话（≤ 26 字）；
 * 4. 错字「直」不再出现（直是 / 直好 / 直先去）；
 * 5. 1440 下页面高度不再超过 2350px；960 / 1280 / 1440 无横向溢出。
 *
 * 跑法：先 npx vite build，再在 e2e 目录 node setup-direction-layout.mjs
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_SDL ?? 4348)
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
const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })
const R = []
const check = (n, a, e) => {
  const ok = JSON.stringify(a) === JSON.stringify(e)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}: ${JSON.stringify(a)}${ok ? '' : ` (应为 ${JSON.stringify(e)})`}`)
  R.push(ok)
}
const ok = (n, cond, got) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${n}: ${JSON.stringify(got)}`)
  R.push(!!cond)
}

/** 建一个项目（filled=true 填满选题，false 全空），返回已进入选题页的 page */
async function openSetup(filled) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.__errors = errors
  await page.goto(BASE)
  await page.evaluate(async (isFilled) => {
    localStorage.setItem('nf:sync-token', 'e2e')
    localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
    await new Promise((resolve) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => {
        const db = r.result
        const now = Date.now()
        const tx = db.transaction(['projects'], 'readwrite')
        tx.objectStore('projects').put({
          id: 1,
          gid: crypto.randomUUID(),
          title: isFilled ? '选题清场满态' : '选题清场空态',
          genreGroup: isFilled ? '都市' : '',
          subGenres: isFilled ? ['都市异能'] : [],
          tags: isFilled ? ['规则怪谈', '无女主', '群像'] : [],
          pitch: isFilled ? '一个被规则怪谈卷进夜班的便利店店员，只能靠卖货换线索' : '',
          channel: isFilled ? '男频免费' : '',
          targetWords: isFilled ? 2000000 : 0,
          chapterWords: isFilled ? 3000 : 0,
          dailyWords: isFilled ? 6000 : 0,
          createdAt: now,
          updatedAt: now,
        })
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => resolve(false)
      }
      r.onerror = () => resolve(false)
    })
  }, filled)
  await sleep(500)
  await page.reload()
  await enterWorkbench(page)
  await page.goto(`${BASE}/#/setup`)
  await page.waitForSelector('#sec-genre', { timeout: 20000 })
  await sleep(300)
  return page
}

const REMOVED = ['这些词什么意思', '从这三步开始', '顺序点一遍', '直是', '直好', '直先去', '只作参考', '换设备也在']

try {
  /* ---------- 空态 ---------- */
  const page = await openSetup(false)
  const main = page.locator('#main')
  const emptyText = await main.innerText()
  for (const w of REMOVED) ok(`空态不含「${w}」`, !emptyText.includes(w), emptyText.includes(w))

  const hero = page.locator('[data-testid="setup-hero"]')
  ok('空态 Hero 在', (await hero.count()) === 1, await hero.count())
  const heroText = await hero.innerText()
  ok('空态 Hero 只留一句提示', heroText.replace(/\s+/g, '').length <= 30, heroText.replace(/\s+/g, ''))
  ok('空态 Hero 没有「—」占位', !heroText.includes('—'), heroText.includes('—'))
  ok('空态 Hero 没有圆环', (await hero.locator('svg').count()) === 0, await hero.locator('svg').count())

  const descLen = (await page.locator('header p').first().innerText()).replace(/\s+/g, '').length
  ok('页头描述 ≤ 26 字', descLen <= 26, descLen)

  for (const [w, limit] of [[1440, 2520], [1280, 2560], [960, 3050]]) {
    await page.setViewportSize({ width: w, height: 1000 })
    await sleep(350)
    const m = await page.evaluate(() => {
      const el = document.getElementById('main')
      return {
        sh: el ? el.scrollHeight : 0,
        ox: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }
    })
    console.log(`  空态 ${w}: scrollHeight=${m.sh} 横向溢出=${m.ox}`)
    ok(`空态 ${w} 横向不溢出`, m.ox <= 0, m.ox)
    if (w === 1440) ok('空态 1440 高度 ≤ 2520', m.sh <= limit, m.sh)
    if (w === 960) ok('空态 960 高度 ≤ 3050', m.sh <= limit, m.sh)
  }

  /* ---------- 批次 B：断点（两栏常驻，宽度单调） ---------- */
  const geom = []
  for (const w of [960, 1024, 1440]) {
    await page.setViewportSize({ width: w, height: 1000 })
    await sleep(350)
    const g = await page.evaluate(() => {
      const main = document.getElementById('main')
      const left = document.getElementById('sec-genre')?.closest('div.space-y-5')
      const card = [...main.querySelectorAll('span')].find((s) => s.textContent?.trim() === '选题体检')
      return {
        w: innerWidth,
        left: left ? Math.round(left.getBoundingClientRect().width) : 0,
        checkTop: card ? Math.round(card.getBoundingClientRect().top) : -1,
        ox: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }
    })
    geom.push(g)
    console.log(`  ${w}: 左栏 ${g.left} / 体检 top ${g.checkTop} / 溢出 ${g.ox}`)
  }
  ok('960 体检卡与题材同屏（top < 900）', geom[0].checkTop >= 0 && geom[0].checkTop < 900, geom[0].checkTop)
  ok('1024 体检卡与题材同屏（top < 900）', geom[1].checkTop >= 0 && geom[1].checkTop < 900, geom[1].checkTop)
  ok('960 左栏 ≥ 390', geom[0].left >= 390, geom[0].left)
  ok('1024 左栏 ≥ 450', geom[1].left >= 450, geom[1].left)
  ok('1440 左栏 ≥ 860', geom[2].left >= 860, geom[2].left)
  ok('左栏宽随窗宽单调增长', geom[0].left < geom[1].left && geom[1].left < geom[2].left, geom.map((g) => g.left))
  ok('三档无横向溢出', geom.every((g) => g.ox <= 0), geom.map((g) => g.ox))

  /* ---------- 满态 ---------- */
  const page2 = await openSetup(true)
  const main2 = page2.locator('#main')
  const fullText = await main2.innerText()
  for (const w of REMOVED) ok(`满态不含「${w}」`, !fullText.includes(w), fullText.includes(w))
  ok('满态 Hero 有圆环', (await page2.locator('[data-testid="setup-hero"] svg').count()) > 0, await page2.locator('[data-testid="setup-hero"] svg').count())

  for (const w of [1440, 1280, 960]) {
    await page2.setViewportSize({ width: w, height: 1000 })
    await sleep(350)
    const m = await page2.evaluate(() => {
      const el = document.getElementById('main')
      return {
        sh: el ? el.scrollHeight : 0,
        ox: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }
    })
    console.log(`  满态 ${w}: scrollHeight=${m.sh} 横向溢出=${m.ox}`)
    ok(`满态 ${w} 横向不溢出`, m.ox <= 0, m.ox)
    if (w === 1440) ok('满态 1440 高度 ≤ 2350（批次 C 后收紧）', m.sh <= 2350, m.sh)
  }

  /* ---------- 批次 C：四环分数改成四条证据 ---------- */
  const market = page2.locator('#sec-market')
  const mText = await market.innerText()
  for (const gone of ['四环总分', '准入线 80 分', '25 分 =', '/100', '还差 ']) {
    ok(`满态不含「${gone}」`, !mText.includes(gone), mText.includes(gone))
  }
  const ev = (await page2.locator('[data-testid="topic-total"]').innerText()).replace(/\s+/g, '')
  ok('证据计数是 N/4', /^\d\/4$/.test(ev), ev)
  for (const k of ['scans', 'benchmarks', 'selling', 'risks']) {
    ok(`四条证据里有 ${k}`, (await page2.locator(`[data-testid="ev-${k}"]`).count()) === 1, k)
  }
  ok('证据行文案不含「分」', !(await page2.locator('ul[aria-label="四条证据"]').innerText()).includes('分'), '')
  await page2.locator('[data-testid="ev-risks"]').click()
  await sleep(600)
  const inView = await page2.locator('#risk').evaluate((el) => {
    const r = el.getBoundingClientRect()
    return r.top < innerHeight && r.bottom > 0
  })
  ok('点证据行会滚到对应输入区', inView, inView)
  await page2.setViewportSize({ width: 1440, height: 1000 })
  await sleep(300)

  ok('空态无未捕获异常', page.__errors.length === 0, page.__errors.slice(0, 2))
  ok('满态无未捕获异常', page2.__errors.length === 0, page2.__errors.slice(0, 2))
} catch (e) {
  console.error('EXCEPTION', e)
  R.push(false)
} finally {
  await browser.close()
  server.kill()
}
const bad = R.filter((x) => !x).length
console.log(`\n${R.length - bad}/${R.length} 通过${bad ? `，${bad} 条失败` : ''}`)
process.exit(bad ? 1 : 0)
