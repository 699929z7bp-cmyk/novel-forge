/**
 * 设定页增强的浏览器契约用例：
 *   1. 势力分区：列表渲染、搜索过滤、类型下拉筛选
 *   2. 人物档案新字段可见（外貌/性格/口头禅/信物/阵营/弧光）
 *   3. 名词表新字段可见（别称/关联/状态/备注）
 * 跑法：先 npm run build，再 node e2e/setting.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4177)
const BASE = `http://127.0.0.1:${PORT}`
const SHOT_DIR = path.join(root, '.tmp-export')

if (!existsSync(path.join(root, 'dist', 'index.html'))) {
  console.error('dist/ 不存在，先跑 npm run build')
  process.exit(1)
}

const { chromium } = await import('playwright')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(
  process.execPath,
  [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
  { cwd: root, stdio: 'ignore' },
)
const stop = () => { if (!server.killed) server.kill() }
process.on('exit', stop)
for (let i = 0; i < 80; i++) {
  try { if ((await fetch(BASE)).ok) break } catch { await sleep(250) }
}

const fail = []
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : `  （应为 ${JSON.stringify(expected)}）`}`)
  if (!ok) fail.push(name)
}

const CHROME =
  process.env.PW_CHROME ??
  'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe'
const browser = await chromium.launch({
  headless: true,
  ...(existsSync(CHROME) ? { executablePath: CHROME } : {}),
})
const errors = []
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await ctx.addInitScript(() => {
    localStorage.setItem('nf:sync-token', 's-fake-token')
    localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  })
  await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())

  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(String(e)))

  await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await page.evaluate(() => new Promise((res) => {
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => {
      const db = r.result
      const now = Date.now()
      const tx = db.transaction(['projects', 'characters', 'terms', 'factions'], 'readwrite')
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: '设定契约书', genreGroup: '玄幻', subGenres: [], tags: [],
        pitch: '契约用例', channel: '男频免费', targetWords: 200000, chapterWords: 2000, dailyWords: 6000,
        stockWords: 0, startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      tx.objectStore('characters').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, name: '李剑', aliases: ['阿剑'], role: '主角',
        appearance: '青衫长剑', personality: '沉稳', want: '复仇', obstacle: '身世', relationCurve: '—',
        catchphrase: '剑在人在', keepsake: '破剑', faction: '青云宗', arc: '懦弱 → 担当', firstChapter: 1,
        createdAt: now, updatedAt: now,
      })
      tx.objectStore('terms').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, name: '青云宗', type: '势力', aliases: ['青云'],
        definition: '正道宗门', related: '李剑', status: '已登场', note: '东域', firstChapter: 1,
        createdAt: now, updatedAt: now,
      })
      tx.objectStore('factions').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, name: '青云宗', type: '宗门',
        ideology: '剑修一脉', stance: '正道东域', allies: [], enemies: ['魔教'],
        members: '李剑', note: '', revealVolume: null, order: 1, createdAt: now, updatedAt: now,
      })
      tx.oncomplete = res
    }
  }))
  await page.reload({ waitUntil: 'domcontentloaded' })
  await enterWorkbench(page)

  // ── 1. 势力分区 ───────────────────────────────────────────────────
  await page.goto(`${BASE}/#/setting?tab=势力`, { waitUntil: 'domcontentloaded' })
  await page.locator('text=青云宗').first().waitFor({ timeout: 10000 })
  const body1 = await page.locator('main, section, .min-h-0').first().innerText()
  check('势力条目名称与类型可见', body1.includes('青云宗') && body1.includes('宗门'), true)

  const search = page.locator('input[placeholder="搜索…"]')
  check('势力分区出现搜索框', await search.count(), 1)
  await search.fill('剑修')
  await sleep(200)
  check('按理念关键字搜索命中', await page.locator('text=青云宗').count() > 0, true)
  await search.fill('不存在的关键字')
  await sleep(200)
  check('不匹配时列表清空', await page.locator('text=青云宗').count(), 0)
  await search.fill('')
  await sleep(200)

  // ── 2. 人物档案：设定页只留入口，字段在人物谱系 ─────────────────
  await page.goto(`${BASE}/#/setting?tab=人物`, { waitUntil: 'domcontentloaded' })
  await page.getByRole('tab', { name: /^人物/ }).click()
  await page.waitForTimeout(400)
  const settingPerson = await page.locator('main').first().innerText()
  check('设定页人物区不再重复建档，给出人物谱系入口', settingPerson.includes('去人物谱系'), true)

  await page.goto(`${BASE}/#/characters`, { waitUntil: 'domcontentloaded' })
  await page.locator('text=李剑').first().waitFor({ timeout: 10000 })
  const charBody = await page.locator('main').first().innerText()
  for (const label of ['外貌形象', '性格', '口头禅 / 语言习惯', '信物 / 随身物', '所属阵营 / 势力', '人物弧光']) {
    check(`人物字段「${label}」可见`, charBody.includes(label), true)
  }

  // ── 3. 名词表新字段 ───────────────────────────────────────────────
  await page.goto(`${BASE}/#/setting?tab=名词表`, { waitUntil: 'domcontentloaded' })
  await page.locator('text=青云宗').first().waitFor({ timeout: 10000 })
  const termBody = await page.locator('main').first().innerText()
  for (const label of ['别称 / 别名', '关联人物 / 势力', '状态', '备注']) {
    check(`名词字段「${label}」可见`, termBody.includes(label), true)
  }

  mkdirSync(SHOT_DIR, { recursive: true })
  await page.screenshot({ path: path.join(SHOT_DIR, 'e2e-setting.png') })
  check('全程无页面异常', errors, [])
} finally {
  await browser.close()
  stop()
}

if (fail.length) {
  console.error(`\n${fail.length} 项失败：${fail.join('、')}`)
  process.exit(1)
}
console.log('\n全部通过')