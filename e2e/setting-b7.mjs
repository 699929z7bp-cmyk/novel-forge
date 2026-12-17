/**
 * D2 只读分享 + D3 批注的端到端用例。
 *
 * 守四件事：
 *   1) 页头能生成链接，链接真的能打开一个**没有侧栏、没有输入框**的只读页；
 *   2) 读者能在条目上留批注，刷新还在；
 *   3) 作者端看得到「N 条批注未处理」，勾掉后归零；
 *   4) 作废后链接打不开，且给出人话理由（不是白屏）。
 *
 * 跑法：npm run test:e2e:setting:b7   （先 npm run build）
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4182)
const BASE = `http://127.0.0.1:${PORT}`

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

  await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await sleep(600)
  await page.evaluate(async () => {
    const db = await new Promise((res) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => res(r.result)
    })
    const now = Date.now()
    const tx = db.transaction(['projects', 'terms'], 'readwrite')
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
  await page.waitForTimeout(1000)

  /* ---------- 生成分享 ---------- */
  await page.getByRole('button', { name: '导出设定集' }).click()
  await sleep(250)
  await page.getByRole('menuitem', { name: /分享只读链接/ }).click()
  await page.waitForTimeout(400)
  has('弹层说清「冻结」的口径', await page.locator('[role="dialog"]').first().innerText(), '快照')
  await page.getByRole('button', { name: '生成新链接并复制' }).click()
  await page.waitForTimeout(900)

  const token = await page.evaluate(async () => {
    const db = await new Promise((res) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => res(r.result)
    })
    const rows = await new Promise((res) => {
      const t = db.transaction('shares', 'readonly')
      const q = t.objectStore('shares').getAll()
      q.onsuccess = () => res(q.result)
    })
    db.close()
    return rows[0]?.token ?? ''
  })
  check('库里落了一条分享', token.length, 16)

  /* ---------- 打开只读页 ---------- */
  await page.goto(`${BASE}/#/s/${token}`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(1000)
  const body = await page.locator('main').first().innerText()
  has('只读标记在', body, '只读')
  has('项目名在', body, '青蚨记 · 设定集')
  has('条目在', body, '青蚨')
  has('定义在', body, '会飞的铜钱，母子相寻。')
  check('没有侧栏（不进工作台外壳）', await page.locator('aside').count(), 0)
  check('没有可改设定的输入框', await page.locator('main textarea:not([id^="note-"])').count(), 0)
  check('没有「导出设定集」按钮', await page.getByRole('button', { name: '导出设定集' }).count(), 0)

  /* ---------- 留批注 ---------- */
  await page.getByRole('button', { name: '批注「青蚨」' }).click()
  await sleep(250)
  await page.locator('#note-terms-青蚨').fill('跟第三章的师承对不上')
  await page.getByRole('button', { name: '留批注' }).click()
  await page.waitForTimeout(600)
  const afterNote = await page.locator('main').first().innerText()
  has('批注出现在条目下', afterNote, '跟第三章的师承对不上')
  has('条目上显示批注数', afterNote, '批注 1')

  const notesInDb = async () =>
    page.evaluate(async () => {
      const db = await new Promise((res) => {
        const r = indexedDB.open('novel-forge')
        r.onsuccess = () => res(r.result)
      })
      const rows = await new Promise((res) => {
        const t = db.transaction('shareNotes', 'readonly')
        const q = t.objectStore('shareNotes').getAll()
        q.onsuccess = () => res(q.result)
      })
      db.close()
      return rows
    })
  const n1 = await notesInDb()
  check('批注落库一条', n1.length, 1)
  check('批注挂在「节 + 条目名」上', [n1[0].sectionId, n1[0].itemTitle], ['terms', '青蚨'])
  check('默认署名是「读者」', n1[0].author, '读者')

  /* ---------- 刷新还在 ---------- */
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(900)
  has('刷新后批注还在', await page.locator('main').first().innerText(), '跟第三章的师承对不上')

  /* ---------- 作者端看得到未处理 ---------- */
  await page.goto(`${BASE}/#/setting`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(900)
  await page.getByRole('button', { name: '导出设定集' }).click()
  await sleep(250)
  await page.getByRole('menuitem', { name: /分享只读链接/ }).click()
  await page.waitForTimeout(500)
  const dlg = await page.locator('[role="dialog"]').first().innerText()
  has('作者端看到未处理批注数', dlg, '1 条批注未处理')
  has('作者端看到打开次数', dlg, '打开')
  await page.getByRole('button', { name: '关掉' }).click()
  await sleep(250)

  /* ---------- 勾掉批注 ---------- */
  await page.goto(`${BASE}/#/s/${token}`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(800)
  await page.getByRole('button', { name: '勾掉' }).click()
  await page.waitForTimeout(500)
  const n2 = await notesInDb()
  check('勾掉是 resolved，不是删除', [n2.length, n2[0].resolved], [1, true])

  await page.goto(`${BASE}/#/setting`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(800)
  await page.getByRole('button', { name: '导出设定集' }).click()
  await sleep(250)
  await page.getByRole('menuitem', { name: /分享只读链接/ }).click()
  await page.waitForTimeout(500)
  const dlg2 = await page.locator('[role="dialog"]').first().innerText()
  check('勾掉后不再显示未处理', /条批注未处理/.test(dlg2), false)

  /* ---------- 作废 ---------- */
  await page.getByRole('button', { name: '作废' }).click()
  await page.waitForTimeout(600)
  await page.goto(`${BASE}/#/s/${token}`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(800)
  const dead = await page.locator('main').first().innerText()
  has('作废后给出人话理由', dead, '已经被作者作废')
  check('作废页没有内容区', await page.locator('article').count(), 0)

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
