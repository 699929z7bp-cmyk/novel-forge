/**
 * 全站一致性 + 连通性门禁（0.3.8 起）
 *
 * 六页用同一份数据，逐个查四件事：
 *   1. 页面能开：不落错误边界、不报 trim / undefined 一类运行时错
 *   2. 站与站之间能走：每一站都能回上一站，下一站有出口，方向条三页口径一致
 *   3. 上一站的数据真的到了下一站：方向六维、一句话、细纲的视角/故事天/支线
 *   4. 960 最小窗口不横向溢出、回上一站的箭头还在
 *
 * 跑法：先 `npx vite build`，再
 *   $env:PW_CHROME='...msedge.exe'; $env:NF_MS_PORT='4410'; node consistency-chain.mjs
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_MS_PORT ?? 4410)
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
    console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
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

/** 一份「六页都读得到东西」的种子：缺字段的行也是故意的（方向行故意不写 likeWhat 等） */
const seed = (page) => page.evaluate(() => new Promise((res) => {
  localStorage.setItem('nf:sync-token', 'e2e-fake-token')
  localStorage.setItem('nf:theme', 'light')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const db = r.result, now = Date.now(), g = () => crypto.randomUUID()
    const want = ['projects', 'direction', 'worldDims', 'powerSystems', 'goldenFingers', 'factions', 'characters', 'terms', 'constraints', 'numericFacts', 'volumes', 'chapters', 'foreshadows', 'benchmarks']
    const names = [...db.objectStoreNames].filter((n) => want.includes(n))
    const tx = db.transaction(names, 'readwrite')
    for (const n of names) tx.objectStore(n).clear()
    const put = (t, v) => tx.objectStore(t).put({ gid: g(), createdAt: now, updatedAt: now, ...v })
    put('projects', { id: 1, title: '夜班守则', genreGroup: '现实与时代类', subGenres: ['现代都市'], tags: ['规则怪谈', '无女主'], pitch: '一个被规则怪谈卷进夜班的便利店店员，只能靠卖货换线索。', channel: '男频', targetWords: 2000000, chapterWords: 2000, dailyWords: 6000, stockWords: 150000, startDate: '2026-01-01' })
    // 故意只写六维 + 一句话：likeWhat / different / note 缺失，验证方向页不会被半截数据打崩
    put('direction', { projectId: 1, pov: '第三人称限知', structure: '单线推进', tone: '冷幽默', style: '口语短句', mainPleasure: '规则破解', mainHook: '悬念钩', oneLine: '一个只能靠卖货换线索的夜班店员，在规则怪谈里做账。', discipline: ['不写超过 300 字的设定说明文'], version: 1, history: [] })
    put('worldDims', { id: 1, projectId: 1, dimension: '地理', content: '北境小城，一条通宵街。', revealVolume: 1, order: 1 })
    put('powerSystems', { id: 1, projectId: 1, tiers: [{ name: '记账人', mark: '一级', condition: '卖出一件货', revealVolume: 1 }], advance: '按交易量升阶', jumpRule: '不许跳阶', ceiling: '账本主人', relation: '金手指即体系' })
    put('goldenFingers', { id: 1, projectId: 1, name: '夜班账本', ability: '记录每笔交易的真实代价', boundary: '只能记不能改', cost: '记忆', growthPath: '账页增加', failCondition: '账本被烧', counter: '涂改液', revealVolume: 1 })
    put('factions', { id: 1, projectId: 1, name: '通宵街管委会', type: '官方', ideology: '维持规则', stance: '中立', allies: [], enemies: [], note: '', revealVolume: 1, order: 1 })
    put('characters', { id: 1, projectId: 1, name: '沈砚', aliases: ['阿砚'], role: '主角', want: '查清姐姐失踪', obstacle: '守则不许问', relationCurve: '从躲到查', firstChapter: 1 })
    put('terms', { id: 1, projectId: 1, name: '守则', type: '规则', definition: '贴在货架上的手写规则', aliases: ['条例'], revealVolume: 1, note: '' })
    put('constraints', { id: 1, projectId: 1, label: '不许说规则', abilityKeyword: '兑换', forbidKeyword: '说出规则', note: '', enabled: true })
    put('numericFacts', { id: 1, projectId: 1, name: '通宵街长度', value: 1200, unit: '米', note: '' })
    put('volumes', { id: 1, projectId: 1, index: 1, title: '第三只货架', goal: '立起守则', conflict: '店员与规则', climax: '第一次兑换', hook: '姐姐的账页', fromChapter: 1, toChapter: 3 })
    const para = '便利店的灯在凌晨三点会自己闪两下。他数过，不多不少，两下。'
    put('chapters', { id: 1, projectId: 1, index: 1, title: '第三只货架', goal: '第一次触发守则', conflict: '货架上的东西在动', hookType: '悬念', pleasureType: '破解', characterIds: [1], wordTarget: 2000, content: Array.from({ length: 8 }, () => para).join('\n\n'), status: 'done', storyDay: 1, tags: [], sideLine: '主线 · 查姐姐', viewpoint: '第三人称 · 沈砚' })
    put('chapters', { id: 2, projectId: 1, index: 2, title: '换班的人', goal: '', conflict: '', hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, content: '', status: 'todo', storyDay: 2 })
    put('foreshadows', { id: 1, projectId: 1, content: '账本缺的那一页', plantChapter: 1, planChapter: 2, resolved: false, note: '' })
    put('benchmarks', { id: 1, projectId: 1, title: '夜班便利店', author: '某某', words: 180, status: '连载', favorites: 120000, firstOrder: 8000, dailyWords: 6000, chapterWords: 2400, rating: 9.2, tags: ['规则怪谈'], blurb: '夜班怪谈', opening: '灯闪两下', pitchClash: false })
    tx.oncomplete = res
  }
}), undefined)

const PAGES = [
  ['setup', '/setup', '选题'],
  ['direction', '/direction', '创作方向'],
  ['setting', '/setting', '设定'],
  ['outline', '/outline', '大纲'],
  ['chapters', '/chapters', '细纲'],
  ['manuscript', '/manuscript', null],
]

const { chromium } = await import('playwright')
const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
const page = await ctx.newPage()
const errs = []
page.on('console', (m) => {
  const t = m.text()
  if (m.type() === 'error' && !t.includes('Failed to load')) errs.push(t.slice(0, 160))
})
await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await seed(page)
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)

/* ── 1. 六页都能开，标题与面包屑对得上 ── */
const seen = {}
for (const [name, route, title] of PAGES) {
  errs.length = 0
  await page.goto(`${BASE}/#${route}`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('main', { timeout: 15000 })
  await sleep(1800)
  const snap = await page.evaluate(() => ({
    text: document.body.innerText,
    h1: document.querySelector('main h1')?.textContent?.trim() ?? '',
    crumb: document.querySelector('[data-testid="nf-crumb"]')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }))
  seen[name] = snap
  check(`${name} 落在错误边界之外`, !snap.text.includes('这一页出了点问题'), snap.text.slice(0, 60))
  check(`${name} 没有运行时错误`, errs.length === 0, errs)
  if (title) check(`${name} 页头标题是「${title}」`, snap.h1 === title, snap.h1)
  check(`${name} 1440 无横向溢出`, snap.overflow <= 0, snap.overflow)
}

/* ── 2. 上一站的数据真的到了这一站 ── */
const ONE_LINE = '在规则怪谈里做账'
check('方向页读到选题的一句话定位', seen.direction.text.includes(ONE_LINE))
const SIX = '第三人称限知 · 单线推进 · 冷幽默 · 口语短句 · 规则破解 · 悬念钩'
for (const p of ['setting', 'outline', 'chapters']) {
  check(`${p} 的方向条与方向页同一口径（六维一横排）`, seen[p].text.includes(SIX), seen[p].text.slice(0, 120))
  check(`${p} 的方向条留着「改方向」`, (seen[p].text.match(/改方向/g) ?? []).length >= 1)
}
check('大纲页读到卷', seen.outline.text.includes('第三只货架'))
check('细纲页读到章与出场人物', seen.chapters.text.includes('第三只货架') && seen.chapters.text.includes('沈砚'))
check('正文页读到本章细纲的目标', seen.manuscript.text.includes('第一次触发守则'))
check('正文页读到本章视角（细纲填的）', seen.manuscript.text.includes('视角 · 第三人称 · 沈砚'))
check('正文页读到故事天', /第\s*1\s*天/.test(seen.manuscript.text))
check('正文页读到支线', seen.manuscript.text.includes('主线 · 查姐姐'))
check('正文页的伏笔卡读到伏笔簿', seen.manuscript.text.includes('账本缺的那一页'))

/* ── 3. 每一站能回上一站，下一站有出口 ── */
const BACK = [
  ['direction', 'nf-prev-setup', '#/setup'],
  ['setting', 'nf-prev-direction', '#/direction'],
  ['outline', 'nf-prev-setting', '#/setting'],
  ['chapters', 'nf-prev-outline', '#/outline'],
]
for (const [name, testId, href] of BACK) {
  await page.goto(`${BASE}/#${PAGES.find((p) => p[0] === name)[1]}`, { waitUntil: 'domcontentloaded' })
  await sleep(1200)
  const el = await page.$(`[data-testid="${testId}"]`)
  check(`${name} 有「回上一站」`, !!el)
  if (el) {
    check(`${name} 的「回上一站」指向 ${href}`, (await el.getAttribute('href')) === href, await el.getAttribute('href'))
    const label = await el.getAttribute('aria-label')
    check(`${name} 的「回上一站」有无障碍名字`, !!label, label)
  }
}
check('选题是第一步，不给「回上一站」', !(await page.$('[data-testid="nf-prev-"]')))

const fwd = [
  ['setup', '/direction', '方向'],
  ['direction', '/setting', '设定'],
  ['outline', '/chapters', '细纲'],
  ['chapters', '/manuscript', '正文'],
]
for (const [name, href, label] of fwd) {
  await page.goto(`${BASE}/#${PAGES.find((p) => p[0] === name)[1]}`, { waitUntil: 'domcontentloaded' })
  await sleep(1400)
  const links = await page.evaluate(() => [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')))
  check(`${name} 有去${label}的出口`, links.includes(`#${href}`), links.filter((h) => h && h.startsWith('#/')).slice(0, 8))
}

/* ── 4. 960 最小窗口 ── */
await page.setViewportSize({ width: 960, height: 620 })
for (const [name, route] of PAGES) {
  await page.goto(`${BASE}/#${route}`, { waitUntil: 'domcontentloaded' })
  await sleep(1500)
  const m = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    boundary: document.body.innerText.includes('这一页出了点问题'),
  }))
  check(`960 · ${name} 不横向溢出`, m.overflow <= 0, m.overflow)
  check(`960 · ${name} 不落错误边界`, !m.boundary)
}
for (const [name, testId] of BACK.map(([n, id]) => [n, id])) {
  await page.goto(`${BASE}/#${PAGES.find((p) => p[0] === name)[1]}`, { waitUntil: 'domcontentloaded' })
  await sleep(1200)
  const box = await page.evaluate((id) => {
    const el = document.querySelector(`[data-testid="${id}"]`)
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x) }
  }, testId)
  check(`960 · ${name} 的「回上一站」还看得见`, !!box && box.w >= 20 && box.h >= 20, box)
}

/* ── 5. 收尾 ── */
check('六页全程没有 trim / undefined 一类运行时错', errs.length === 0, errs)
await browser.close()
server.kill()

console.log('')
if (fails.length) {
  console.log(`===== ${pass} PASS / ${fails.length} FAIL =====`)
  console.log('FAIL 清单：\n- ' + fails.join('\n- '))
  process.exit(1)
}
console.log(`===== ${pass}/${pass} PASS =====`)
process.exit(0)
