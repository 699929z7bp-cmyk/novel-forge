/**
 * D1 设定集导出的端到端用例：点按钮 → 真的下来一个文件 → 内容对得上。
 *
 * 为什么不能只靠单测：单测证明「树 → 文本」是对的，但它证明不了
 * 「页头那个按钮接上了管线、下载真的触发、文件名没被浏览器改掉」。
 * 这三件事任一断掉，用户看到的就是「点了没反应」。
 *
 * 跑法：npm run test:e2e:setting:b6   （先 npm run build）
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4181)
const BASE = `http://127.0.0.1:${PORT}`
const SHOT_DIR = path.join(root, '.tmp-export')

if (!existsSync(path.join(root, 'dist', 'index.html'))) {
  console.error('dist/ 不存在，先跑 npm run build')
  process.exit(1)
}

let chromium
try {
  ;({ chromium } = await import('playwright'))
} catch {
  console.error('缺 playwright：npm i -D playwright')
  process.exit(1)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function waitServer() {
  for (let i = 0; i < 80; i++) {
    try {
      const res = await fetch(BASE)
      if (res.ok) return
    } catch {
      /* 还没起来 */
    }
    await sleep(250)
  }
  throw new Error(`vite preview 没起来（${BASE}）`)
}

const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  cwd: root,
  stdio: 'ignore',
})
const stop = () => {
  if (!server.killed) server.kill()
}
process.on('exit', stop)

const fail = []
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : `  （应为 ${JSON.stringify(expected)}）`}`,
  )
  if (!ok) fail.push(name)
}
/** 断言「含」而不是「等于」：文案会改，关键在有没有那件事 */
const has = (name, text, needle) => {
  const ok = String(text).includes(needle)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${ok ? '有' : '没有'}「${needle}」`)
  if (!ok) fail.push(name)
}

await waitServer()

const CHROME =
  process.env.PW_CHROME ??
  'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe'
const browser = await chromium.launch({
  headless: true,
  ...(existsSync(CHROME) ? { executablePath: CHROME } : {}),
})

const errors = []
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
  await ctx.addInitScript(() => {
    localStorage.setItem('nf:sync-token', 'e2e-fake-token')
    localStorage.setItem('nf:sync-user', 'e2e')
  })
  await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(String(e)))

  // 灌一本有设定的小书：项目 + 两条名词（一条有别名 / 定义）+ 一个势力 + 力量体系
  await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await sleep(600)
  await page.evaluate(async () => {
    const db = await new Promise((res) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => res(r.result)
    })
    const now = Date.now()
    const tx = db.transaction(['projects', 'terms', 'factions', 'powerSystems'], 'readwrite')
    tx.objectStore('projects').put({
      id: 1,
      gid: crypto.randomUUID(),
      title: '青蚨记',
      genreGroup: '玄幻',
      subGenres: ['东方玄幻'],
      tags: [],
      pitch: '会飞的铜钱。',
      channel: '男频免费',
      targetWords: 200000,
      chapterWords: 2000,
      dailyWords: 6000,
      stockWords: 0,
      startDate: '2026-01-01',
      createdAt: now,
      updatedAt: now,
    })
    tx.objectStore('terms').put({
      id: 1, gid: crypto.randomUUID(), projectId: 1, name: '青蚨', type: '物品',
      definition: '会飞的铜钱，母子相寻。', aliases: ['飞钱'], revealVolume: 1, note: '', createdAt: now, updatedAt: now,
    })
    tx.objectStore('terms').put({
      id: 2, gid: crypto.randomUUID(), projectId: 1, name: '临江新村', type: '地名',
      definition: '江边老小区。', aliases: [], revealVolume: null, note: '', createdAt: now, updatedAt: now,
    })
    tx.objectStore('factions').put({
      id: 1, gid: crypto.randomUUID(), projectId: 1, name: '听雪楼', type: '宗门',
      ideology: '以剑证道', stance: '北境', allies: [], enemies: ['青蚨会'], note: '', revealVolume: 2, order: 1, createdAt: now, updatedAt: now,
    })
    tx.objectStore('powerSystems').put({
      projectId: 1,
      tiers: [{ name: '淬体', mark: '一', condition: '负重百斤', revealVolume: null }],
      advance: '打熬筋骨', jumpRule: '', ceiling: '凡人止步', relation: '', updatedAt: now,
    })
    await new Promise((res) => {
      tx.oncomplete = res
    })
    db.close()
  })

  await page.reload({ waitUntil: 'domcontentloaded' })
  await enterWorkbench(page)
  await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('article')
  await page.locator('article').first().click()
  await page.waitForTimeout(700)
  await page.goto(`${BASE}/#/setting`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(1200)

  const trigger = page.getByRole('button', { name: '导出设定集' })
  check('设定页页头有「导出设定集」', await trigger.count(), 1)

  /* ---------- Markdown ---------- */
  await trigger.click()
  await sleep(300)
  const dlPromise = page.waitForEvent('download', { timeout: 15000 })
  await page.getByRole('menuitem', { name: /Markdown/ }).click()
  const dl = await dlPromise
  const mdPath = await dl.path()
  const md = readFileSync(mdPath, 'utf8')
  has('文件名带「设定集」与项目名', dl.suggestedFilename(), '青蚨记-设定集')
  check('后缀是 .md', /\.md$/.test(dl.suggestedFilename()), true)
  has('Markdown 首行是标题', md, '# 青蚨记 · 设定集')
  has('带目录', md, '## 目录')
  has('名词条目在', md, '### 青蚨')
  has('定义在（信息不是空的）', md, '会飞的铜钱，母子相寻。')
  has('别名在', md, '飞钱')
  has('未标释放写清楚了', md, '未标释放')
  has('势力在', md, '### 听雪楼')
  has('力量体系成表', md, '| 等级 | 标记 | 晋级条件 | 释放卷 |')
  has('页脚有导出说明', md, '本设定集由《墨稿》导出')

  /* ---------- HTML ---------- */
  await trigger.click()
  await sleep(250)
  const dl2Promise = page.waitForEvent('download', { timeout: 15000 })
  await page.getByRole('menuitem', { name: /HTML/ }).click()
  const dl2 = await dl2Promise
  const html = readFileSync(await dl2.path(), 'utf8')
  check('HTML 是单页文件', html.startsWith('<!doctype html>'), true)
  has('HTML 里没有脚本', html.includes('<script') ? '有脚本' : '无脚本', '无脚本')
  has('HTML 带目录锚点', html, 'id="terms"')

  /* ---------- Word ---------- */
  await trigger.click()
  await sleep(250)
  const dl3Promise = page.waitForEvent('download', { timeout: 15000 })
  await page.getByRole('menuitem', { name: /Word/ }).click()
  const dl3 = await dl3Promise
  const buf = readFileSync(await dl3.path())
  check('docx 是 zip（PK 头）', [buf[0], buf[1]], [0x50, 0x4b])
  check('docx 后缀对', /\.docx$/.test(dl3.suggestedFilename()), true)

  // toast 提示：告诉用户导了几节几条，而不是「已导出」这种废话
  const toastText = await page.locator('[role="status"], .toast, body').first().innerText()
  has('导出成功给了具体数字', /已导出 \d+ 节/.test(toastText) ? '已导出 N 节' : '没有', '已导出 N 节')

  await page.screenshot({ path: path.join(SHOT_DIR, 'e2e-bible-export.png') })
  mkdirSync(SHOT_DIR, { recursive: true })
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
process.exit(0)
