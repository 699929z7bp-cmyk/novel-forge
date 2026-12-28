/**
 * 人物页 · B8 回归（C-P1-3 / C-P1-4 / C-P1-5）
 *
 *   1  关系图上名字不再一刀切 4 字：「人物02」「人物12」各自完整，谁也冒充不了谁
 *   2  名字有地方放：圆点按最长名字放大，四个字用 ≥9px 画，不是挤成 7px
 *   3  真放不下的长名字才截，且中间省略（保头保尾），悬停给全名气泡
 *   4  弧线卡头部顺序：徽章 → 名字 → 功能位 → 三件套 → 区间 → 导出（导出在最右，不再贴左）
 *   5  弧线速览分三区：已登场 / 规划中 / 还没进正文也没规划，各区带人数、可折叠
 *   6  分区内可换排序：按首现 / 按功能位 / 按三件套缺口，头部还有一句当前排序在说什么
 *   7  960×620 不横向溢出、无 JS 报错
 *
 * 跑法：先 npm run build，再 node e2e/character-b8.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4244)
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
const ok = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? `: ${extra}` : ''}`)
  if (!cond) fail.push(name)
}

const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 } })
await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))

const ROLES = ['助力者', '主角', '主要对手', '情感线', '对照组', '终极对手']

await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await page.evaluate(async (roles) => {
  localStorage.setItem('nf:theme', 'light')
  localStorage.setItem('nf:sync-token', 's-fake-token')
  localStorage.setItem('nf:active-role', '作者')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  await new Promise((res) => {
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => {
      const db = r.result
      const now = Date.now()
      const tx = db.transaction(['projects', 'chapters', 'characters', 'relations', 'volumes'], 'readwrite')
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: 'B8 弧线', genreGroup: '仙侠', subGenres: [], tags: [], pitch: '',
        channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
        startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      // 三章正文里点到前三个人：他们才是「已登场」
      for (let i = 1; i <= 3; i++) {
        tx.objectStore('chapters').put({
          id: i, gid: crypto.randomUUID(), projectId: 1, index: i, title: `第${i}章`, goal: '', conflict: '',
          hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000,
          content: `第${i}章。人物0${i}推门进来，把刀放在桌上。`, status: 'draft', createdAt: now, updatedAt: now,
        })
      }
      for (let i = 1; i <= 30; i++) {
        // 第 23 个故意用长名字：图上真放不下时才会截断
        const name = i === 23 ? '欧阳慕容长歌雪' : `人物${String(i).padStart(2, '0')}`
        const filled = i === 3 || i === 23 ? 0 : i === 5 ? 1 : i === 6 ? 2 : 3
        tx.objectStore('characters').put({
          id: i, gid: crypto.randomUUID(), projectId: 1, name, aliases: [], role: roles[(i - 1) % roles.length],
          appearance: '', personality: '', want: filled > 0 ? '想要活下来' : '', obstacle: filled > 1 ? '旧账' : '',
          background: '', relationCurve: filled > 2 ? '合作→对立' : '', catchphrase: '', keepsake: '', faction: '',
          arc: '', firstChapter: i <= 12 ? i : null, createdAt: now, updatedAt: now,
        })
      }
      for (let i = 1; i <= 20; i++) {
        const from = (i % 30) + 1
        const to = ((i + 3) % 30) + 1
        tx.objectStore('relations').put({
          id: i, gid: crypto.randomUUID(), projectId: 1, fromId: from, toId: to,
          type: i % 4 === 0 ? '对立' : i % 3 === 0 ? '竞争' : '盟友', sinceChapter: i % 3 === 0 ? null : i,
          note: '', createdAt: now, updatedAt: now,
        })
      }
      tx.oncomplete = res
    }
  })
}, ROLES)
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)
await page.goto(`${BASE}/#/characters`, { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.querySelectorAll('[data-testid="nf-arc-card"]').length > 0, { timeout: 20000 })
await page.waitForFunction(() => document.querySelectorAll('svg text').length > 20, { timeout: 20000 })
await sleep(900)

/* ---------- 1–3 图上的名字 ---------- */
const graph = await page.evaluate(() => {
  const svg = [...document.querySelectorAll('svg')].find((s) => s.querySelectorAll('text').length > 20)
  const texts = [...(svg?.querySelectorAll('text') ?? [])].map((t) => ({
    s: t.textContent ?? '',
    size: Number(t.getAttribute('font-size')),
  }))
  const circles = [...(svg?.querySelectorAll('circle') ?? [])].map((c) => Number(c.getAttribute('r')))
  return { texts, maxR: Math.max(...circles.filter((r) => r > 0) ) }
})
const labels = graph.texts.map((t) => t.s)
ok('图上画了 30 个人的名字', labels.filter((s) => /^人物\d\d$/.test(s)).length >= 25, String(labels.length))
ok('「人物02」整名在图上', labels.includes('人物02'))
ok('「人物12」整名在图上（旧版和人物02 撞成「人物0」）', labels.includes('人物12'))
const fourChar = graph.texts.filter((t) => /^人物\d\d$/.test(t.s))
const minSize = Math.min(...fourChar.map((t) => t.size))
ok('四个字的名字字号 ≥ 9（不是压到 7px）', minSize >= 9, String(minSize))
ok('圆点被放大到 ≥ 20（旧版固定 17）', graph.maxR >= 20, String(graph.maxR))

const longNode = page.locator('svg g[aria-label*="欧阳慕容长歌雪"]')
ok('长名字节点在图上', (await longNode.count()) === 1)
const longLabel = await longNode.locator('text').first().textContent()
ok('长名字才截，且带省略号', /\u2026/.test(longLabel ?? ''), longLabel ?? '')
ok('省略保住头（欧…）', (longLabel ?? '').startsWith('欧'), longLabel ?? '')
ok('省略保住尾（…雪）', (longLabel ?? '').endsWith('雪'), longLabel ?? '')
await longNode.hover()
await sleep(400)
const tooltip = await page.evaluate(() => {
  const svg = [...document.querySelectorAll('svg')].find((s) => s.querySelectorAll('text').length > 20)
  return [...(svg?.querySelectorAll('text') ?? [])].some((t) => (t.textContent ?? '') === '欧阳慕容长歌雪')
})
ok('悬停时出全名气泡', tooltip)

/* ---------- 4 弧线卡头部 ---------- */
const card = page.locator('[data-testid="nf-arc-card"]').first()
const headText = (await card.innerText()).replace(/\s+/g, ' ')
ok('第一件事是来源徽章', /^(正文首现|正文未出现)/.test(headText), headText.slice(0, 18))
const cardBox = await card.boundingBox()
// 0.5.1（批次 B · D1）：三列正文删掉，一人一行；改前单卡 124px
ok('一人一行：卡高 ≤ 52', Boolean(cardBox) && cardBox.height <= 52, String(Math.round(cardBox?.height ?? 0)))
ok('卡里不再挂导出按钮', (await card.locator('[data-testid="nf-card-person"]').count()) === 0)
// 0.5.1（D8）：18 个「导出卡」收成区里一个入口，一次导出全部人物卡拼长图
const arcExport = page.locator('[data-testid="nf-arc-cards"]')
ok('区工具栏只有一个导出入口', (await arcExport.count()) === 1)
ok('入口上写明张数', /导出人物卡（\d+ 张长图）/.test(await arcExport.innerText()), await arcExport.innerText())

/* ---------- 5 分区 ---------- */
const gText = page.locator('[data-testid="nf-arc-group-text"]')
const gPlan = page.locator('[data-testid="nf-arc-group-plan"]')
const gNone = page.locator('[data-testid="nf-arc-group-none"]')
ok('有「已登场」分区', (await gText.count()) === 1)
ok('有「规划中」分区', (await gPlan.count()) === 1)
ok('有「还没进正文也没规划」分区', (await gNone.count()) === 1)
const tHead = (await gText.locator('button').first().innerText()).replace(/\s+/g, ' ')
ok('已登场 3 人（正文里点到的那三个）', /已登场\s*3\s*人/.test(tHead), tHead)
const pHead = (await gPlan.locator('button').first().innerText()).replace(/\s+/g, ' ')
ok('规划中 9 人（填了章号、正文还没到）', /规划中\s*9\s*人/.test(pHead), pHead)
const nHead = (await gNone.locator('button').first().innerText()).replace(/\s+/g, ' ')
ok('未规划 18 人', /还没进正文也没规划\s*18\s*人/.test(nHead), nHead)
const before = await page.locator('[data-testid="nf-arc-card"]').count()
ok('超过 10 人的分区默认收起：先出 3 + 9 = 12 张', before === 12, String(before))
ok(
  '「还没进正文也没规划」默认折叠（18 人，已经是名单）',
  (await gNone.locator('button').first().getAttribute('aria-expanded')) === 'false',
)
await gNone.locator('button').first().click()
await sleep(500)
ok('点开它：30 张全在', (await page.locator('[data-testid="nf-arc-card"]').count()) === 30)
await gText.locator('button').first().click()
await sleep(500)
ok('点「已登场」收起：卡片少 3 张', (await page.locator('[data-testid="nf-arc-card"]').count()) === 27)
ok('收起时 aria-expanded=false', (await gText.locator('button').first().getAttribute('aria-expanded')) === 'false')
await gText.locator('button').first().click()
await sleep(400)
ok('再点展开回 30 张', (await page.locator('[data-testid="nf-arc-card"]').count()) === 30)

/* ---------- 6 排序 ---------- */
const sortSel = page.locator('select[aria-label="弧线排序"]')
ok('弧线区有排序下拉', (await sortSel.count()) === 1)
const firstName = async () => (await page.locator('[data-testid="nf-arc-card"]').first().innerText()).replace(/\s+/g, ' ')
ok('默认按首现：第一张是正文第 1 章的人', (await firstName()).includes('人物01'), (await firstName()).slice(0, 40))
await sortSel.selectOption('role')
await sleep(500)
const roleFirst = await firstName()
ok('按功能位：主角排到第一', roleFirst.includes('人物02') && roleFirst.includes('主角'), roleFirst.slice(0, 40))
const hint1 = await page.locator('[data-testid="nf-arc-sorthint"]').innerText()
ok('排序提示跟着换', /骨架/.test(hint1), hint1)
await sortSel.selectOption('gap')
await sleep(500)
const gapFirst = await firstName()
ok('按三件套缺口：缺 3 项的人排第一', gapFirst.includes('人物03'), gapFirst.slice(0, 40))
ok('卡片上写明缺几项', /三件套缺 3/.test(gapFirst))
await sortSel.selectOption('first')
await sleep(400)

/* ---------- 7 窄窗口 ---------- */
await page.setViewportSize({ width: 960, height: 620 })
await sleep(900)
const ov = await page.evaluate(() => ({
  main: (document.querySelector('main') ?? document.documentElement).scrollWidth - (document.querySelector('main') ?? document.documentElement).clientWidth,
  doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
}))
ok('960 横向不溢出', ov.main <= 0 && ov.doc <= 0, JSON.stringify(ov))
ok('960 分区标题仍在（不换行挤爆）', (await page.locator('[data-testid="nf-arc-group-text"]').count()) === 1)
ok('页面没有 JS 报错', errors.length === 0, errors.slice(0, 2).join(' | '))

await browser.close()
server.kill()
console.log(fail.length ? `\nFAILED ${fail.length}: ${fail.join(' / ')}` : '\nALL PASS')
process.exit(fail.length ? 1 : 0)
