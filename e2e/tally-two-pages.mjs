/**
 * 真双页用例：同一浏览器上下文开两个页面（共享 IndexedDB 与 BroadcastChannel），
 * A 页在正文里写字，B 页停在总览不动 —— B 页侧栏字数必须跟着变，且 B 页没有重新加载。
 *
 * 和 tests/word-tally.test.ts 的分工：
 *   单测（fake-indexeddb + 同进程）验证账本算术与消息格式；
 *   这个用例验证真实链路：Dexie 钩子 → BroadcastChannel → useSyncExternalStore → 重渲染。
 *
 * 跑法：npm run test:e2e    （先 npm run build；脚本自己起 vite preview，用完自己关）
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4174)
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

// 独立端口起预览，不和用户手头 4173 那个抢
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
// --host 127.0.0.1：Windows 上默认只绑 localhost 的 IPv6 解析，node fetch 连不上
const server = spawn(
  process.execPath,
  [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
  { cwd: root, stdio: 'ignore' },
)
const stop = () => {
  if (!server.killed) server.kill()
}
process.on('exit', stop)

const fail = []
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${
      ok ? '' : `  （应为 ${JSON.stringify(expected)}）`
    }`,
  )
  if (!ok) fail.push(name)
}

await waitServer()

const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })

const errors = []
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await ctx.addInitScript(() => {
    localStorage.setItem('nf:sync-token', 'e2e-fake-token')
    localStorage.setItem('nf:sync-user', 'e2e')
    // 每份文档创建时 +1，用来证明 B 页没有重新加载
    sessionStorage.setItem('__nfLoads', String(Number(sessionStorage.getItem('__nfLoads') || 0) + 1))
  })
  await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())

  const A = await ctx.newPage()
  const B = await ctx.newPage()
  for (const [n, p] of [
    ['A', A],
    ['B', B],
  ]) {
    p.on('pageerror', (e) => errors.push(`${n}: ${e}`))
  }

  // 灌一本 2 章、每章 5 字（共 10 字）的书
  await A.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await sleep(500)
  await A.evaluate(async () => {
    const db = await new Promise((res) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => res(r.result)
    })
    const tx = db.transaction(['projects', 'chapters', 'volumes'], 'readwrite')
    const now = Date.now()
    tx.objectStore('projects').put({
      id: 1,
      gid: crypto.randomUUID(),
      title: '双页字数',
      genreGroup: '玄幻',
      subGenres: ['东方玄幻'],
      tags: ['升级', '热血', '系统'],
      pitch: '一个只会数数的少年。',
      channel: '男频免费',
      targetWords: 200000,
      chapterWords: 2000,
      dailyWords: 6000,
      stockWords: 0,
      startDate: '2026-01-01',
      createdAt: now,
      updatedAt: now,
    })
    tx.objectStore('volumes').put({
      id: 1,
      gid: crypto.randomUUID(),
      projectId: 1,
      index: 0,
      title: '第一卷',
      goal: '',
      createdAt: now,
      updatedAt: now,
    })
    const mk = (id, index, content) => ({
      id,
      gid: crypto.randomUUID(),
      projectId: 1,
      volumeId: 1,
      index,
      title: `第${index}章`,
      content,
      status: 'draft',
      hookType: '',
      pleasureType: '',
      characterIds: [],
      wordTarget: 2000,
      goal: '',
      conflict: '',
      createdAt: now,
      updatedAt: now,
    })
    tx.objectStore('chapters').put(mk(1, 1, '一二三四五'))
    tx.objectStore('chapters').put(mk(2, 2, '六七八九十'))
    await new Promise((res) => {
      tx.oncomplete = res
    })
    db.close()
  })
  await A.reload({ waitUntil: 'domcontentloaded' })
  await enterWorkbench(A)
  await A.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await A.waitForSelector('article')
  await A.locator('article').first().click()
  await A.waitForTimeout(800)

  const sideWords = (p) =>
    p.evaluate(() => {
      // 侧栏字数在「项目卡」里（P1 前的写法读总览导航项，那段文案早改了）。
      // 正文页是专注版式、侧栏整个不渲染，所以退到编辑区底栏的本章字数。
      const pick = (sel) => document.querySelector(sel)?.textContent || ''
      const raw =
        pick('[data-testid="sidebar-words"]') || pick('[data-testid="manuscript-words"]')
      const m = raw.match(/([\d,]+)/)
      return m ? Number(m[1].replace(/,/g, '')) : null
    })

  // 等某个字数稳定落定：写库 + 两页各自重算都要时间，固定 sleep 在门禁满载时会假红
  const waitWords = async (page, want, tries = 40) => {
    for (let i = 0; i < tries; i++) {
      if ((await sideWords(page)) === want) return true
      await sleep(200)
    }
    return false
  }

  // B 页停在总览（只读窗口），拿到初始 10 字
  await B.goto(`${BASE}/#/overview`, { waitUntil: 'domcontentloaded' })
  // 总览的字数块要先挂上再读，否则读到 null（机器一慢就假红）
  await B.waitForSelector('[data-testid="sidebar-words"], [data-testid="manuscript-words"]', { timeout: 20000 })
  await waitWords(B, 10)
  await B.waitForTimeout(200)
  check('两页初始字数都是 10', { A: await sideWords(A), B: await sideWords(B) }, { A: 10, B: 10 })

  // A 页进正文，补 5 个字
  await A.goto(`${BASE}/#/manuscript`, { waitUntil: 'domcontentloaded' })
  await A.waitForTimeout(700)
  const opt = A.locator('[role="listbox"] [role="option"]').first()
  if (await opt.count()) await opt.click()
  await A.waitForTimeout(500)
  const ta = A.locator('#manuscript-body')
  await ta.click()
  await ta.press('End')
  await ta.type('甲乙丙丁戊', { delay: 25 })
  await waitWords(A, 15)
  await waitWords(B, 15)
  await A.waitForTimeout(300)

  const after = { A: await sideWords(A), B: await sideWords(B) }
  check('A 页写完是 15', after.A, 15)
  check('B 页不刷新也跟到 15', after.B, 15)
  check('B 页只加载过一次（没重载）', await B.evaluate(() => sessionStorage.getItem('__nfLoads')), '1')

  // 再写 5 个字：确认是持续同步，不是只对了一次
  await ta.press('End')
  await ta.type('天地玄黄宇', { delay: 25 })
  await waitWords(A, 20)
  await waitWords(B, 20)
  await A.waitForTimeout(300)
  check('第二次写完后两页都是 20', { A: await sideWords(A), B: await sideWords(B) }, { A: 20, B: 20 })

  check('全程无页面异常', errors, [])

  mkdirSync(SHOT_DIR, { recursive: true })
  await B.screenshot({ path: path.join(SHOT_DIR, 'e2e-tally-B.png') })
  await A.screenshot({ path: path.join(SHOT_DIR, 'e2e-tally-A.png') })
  console.log(`截图：.tmp-export/e2e-tally-{A,B}.png`)
} finally {
  await browser.close()
  stop()
}

if (fail.length) {
  console.error(`\n${fail.length} 项失败：${fail.join('、')}`)
  process.exit(1)
}
console.log('\n全部通过')
