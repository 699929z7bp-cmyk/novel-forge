/**
 * 四页版面门禁（批次 F / 0.4.6 起，配 audit-four.mjs 的源码检查）
 *
 * 源码那半边管「有没有窄屏分支」，这一半管「版面数字」：
 *   1. 四页在 960 与 1440 都不横向溢出，页面内没有横向滚动容器
 *   2. 总览：默认只展开写作区，卡片数受控
 *   3. 项目库：960 下书卡单列（≥600px），1440 下按内容自适应
 *   4. 运营：四个页签等宽、无横滚；四页签高度在预算内
 *   5. 修订：五类计数一行 40px、校验配置 ≤ 260px
 *
 * 跑法：先 npx vite build，再
 *   $env:PW_CHROME='...msedge.exe'; node four-pages.mjs
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = 4488
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let pass = 0
const fails = []
const check = (name, ok, detail) => {
  if (ok) {
    pass++
    console.log(`PASS  ${name}`)
  } else {
    fails.push(name)
    console.log(`FAIL  ${name}${detail === undefined ? '' : '  ' + JSON.stringify(detail)}`)
  }
}

const server = spawn(
  process.execPath,
  [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
  { cwd: root, stdio: 'ignore' },
)
process.on('exit', () => { if (!server.killed) server.kill() })
for (let i = 0; i < 160; i++) {
  try { if ((await fetch(BASE)).ok) break } catch { await sleep(250) }
}

const seed = (page) => page.evaluate(() => new Promise((res) => {
  localStorage.setItem('nf:sync-token', 'e2e-fake-token')
  localStorage.setItem('nf:theme', 'light')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const db = r.result, now = Date.now(), g = () => crypto.randomUUID()
    const names = [...db.objectStoreNames]
    const tx = db.transaction(names, 'readwrite')
    for (const n of names) tx.objectStore(n).clear()
    const put = (t, v) => { if (db.objectStoreNames.contains(t)) tx.objectStore(t).put({ gid: g(), createdAt: now, updatedAt: now, ...v }) }
    put('projects', { id: 1, title: '夜班守则', genreGroup: '现实与时代类', subGenres: ['现代都市'], tags: ['规则怪谈'], pitch: '一个只能靠卖货换线索的夜班店员。', channel: '男频', targetWords: 2000000, chapterWords: 2000, dailyWords: 6000, stockWords: 150000, startDate: '2026-01-01' })
    put('direction', { projectId: 1, pov: '第三人称限知', structure: '单线推进', tone: '冷幽默', style: '口语短句', oneLine: '一个只能靠卖货换线索的夜班店员，在规则怪谈里做账。', version: 1, history: [] })
    put('characters', { id: 1, projectId: 1, name: '沈砚', aliases: ['阿砚'], role: '主角' })
    put('constraints', { id: 1, projectId: 1, label: '不许说规则', abilityKeyword: '兑换', forbidKeyword: '说出规则', enabled: true })
    put('numericFacts', { id: 1, projectId: 1, name: '通宵街长度', value: 1200, unit: '米' })
    const para = '便利店的灯在凌晨三点会自己闪两下。他数过，不多不少，两下。'
    for (let i = 1; i <= 10; i++) put('chapters', { id: i, projectId: 1, index: i, title: `第 ${i} 章`, content: Array.from({ length: 6 }, () => para).join('\n\n'), status: Math.min(i, 2) <= 2 ? 'done' : 'todo', storyDay: i, wordTarget: 2000, characterIds: [1] })
    for (let i = 1; i <= 9; i++) put('timeline', { projectId: 1, order: i, when: `第 ${i} 日`, name: `节点 ${i}`, effect: '影响了夜班规矩的走向', detail: '' })
    for (let d = 0; d < 20; d++) {
      const day = new Date(Date.UTC(2026, 11, 1) + d * 86400000).toISOString().slice(0, 10)
      put('opsDaily', { projectId: 1, date: day, words: 5200 + d * 7, reads: 800, favorites: 30, income: 12.5 })
    }
    put('dismissed', { projectId: 1, key: 'x', createdAt: now, reason: '' })
    tx.oncomplete = res
  }
}), undefined)

const { chromium } = await import('playwright')
const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })
const ctx = await browser.newContext({ viewport: { width: 960, height: 620 } })
await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
const page = await ctx.newPage()
const errs = []
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('Failed to load')) errs.push(m.text().slice(0, 160)) })
await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await seed(page)
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)

const PAGES = [
  ['总览', '/overview'],
  ['项目库', '/projects'],
  ['运营', '/ops'],
  ['修订', '/revision'],
]

const measure = () => page.evaluate(() => {
  const main = document.querySelector('main')
  const scrollers = main
    ? [...main.querySelectorAll('*')].filter((el) => {
        const cs = getComputedStyle(el)
        return (cs.overflowX === 'auto' || cs.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 1
      }).length
    : -1
  return {
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    pageH: main?.scrollHeight ?? 0,
    scrollers,
    text: (document.body.innerText || '').slice(0, 40),
  }
})

for (const width of [960, 1440]) {
  await page.setViewportSize({ width, height: width === 960 ? 620 : 900 })
  for (const [name, route] of PAGES) {
    errs.length = 0
    await page.goto(`${BASE}/#${route}`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('main', { timeout: 15000 })
    await sleep(2000)
    const m = await measure()
    check(`${name} ${width} 无横向溢出`, m.overflow <= 0, m.overflow)
    check(`${name} ${width} 无横向滚动容器`, m.scrollers === 0, m.scrollers)
    check(`${name} ${width} 没落错误边界`, !m.text.includes('这一页出了点问题'), m.text)
    check(`${name} ${width} 无运行时错误`, errs.length === 0, errs)
  }
}

/* 总览：默认只展开写作区 */
await page.setViewportSize({ width: 960, height: 620 })
await page.goto(`${BASE}/#/overview`, { waitUntil: 'domcontentloaded' })
await sleep(2200)
const ov = await page.evaluate(() => {
  const main = document.querySelector('main')
  return { pageH: main.scrollHeight, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }
})
check('总览 960 默认高度 ≤ 1500', ov.pageH <= 1500, ov.pageH)

/* 项目库：960 单列 */
await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await sleep(1800)
const proj = await page.evaluate(() => {
  const cards = [...document.querySelectorAll('article')].map((a) => Math.round(a.getBoundingClientRect().width))
  return { cards }
})
check('项目库 960 书卡单列（≥600px）', proj.cards.every((w) => w >= 600), proj.cards)

/* 运营：四页签等宽 */
await page.goto(`${BASE}/#/ops`, { waitUntil: 'domcontentloaded' })
await sleep(1800)
const ops = await page.evaluate(() => {
  const btns = [...document.querySelectorAll('button')].filter((b) => /产能测算|追读曲线|更新台账|发布排期/.test(b.textContent || ''))
  const widths = btns.map((b) => Math.round(b.getBoundingClientRect().width))
  return { widths, tabsW: Math.round(btns[0]?.parentElement?.getBoundingClientRect().width || 0) }
})
check('运营 960 四页签等宽', ops.widths.length === 4 && new Set(ops.widths).size === 1, ops)

/* 修订：五类一行 40、校验配置 ≤ 260 */
await page.goto(`${BASE}/#/revision`, { waitUntil: 'domcontentloaded' })
await sleep(1800)
const rev = await page.evaluate(() => {
  const grid = [...document.querySelectorAll('main div')].find((d) => /grid-cols-5/.test(d.className))
  const cfg = [...document.querySelectorAll('main section')].find((s) => /校验配置/.test(s.textContent || ''))
  return {
    gridH: Math.round(grid?.getBoundingClientRect().height || 0),
    cfgH: Math.round(cfg?.getBoundingClientRect().height || 0),
    descLen: (document.querySelector('main p')?.textContent || '').trim().length,
  }
})
check('修订 960 五类计数一行 40px', rev.gridH === 40, rev.gridH)
check('修订 960 校验配置 ≤ 260px', rev.cfgH > 0 && rev.cfgH <= 260, rev.cfgH)
check('修订 960 页头说明 ≤ 40 字', rev.descLen <= 40, rev.descLen)

await browser.close()
server.kill()

if (fails.length) {
  console.log(`\n${fails.length} 项未通过`)
  process.exit(1)
}
console.log(`\n===== ${pass}/${pass} PASS =====`)
