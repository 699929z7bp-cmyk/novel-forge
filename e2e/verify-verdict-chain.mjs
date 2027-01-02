/**
 * 拍板的跨页联动（0.9.9）。跑法：先 npx vite build，再 node e2e/verify-verdict-chain.mjs
 *
 * 选题页能写 verdict 之后，「同一份口径」这半句必须有证据：
 *   1) 项目库卡片上真的显示「历史决定：做 / 换角度 / 不做」；
 *   2) 更早版本留下的旧值（go / drop）显示「旧记录」，**不许**被当成「不做」（那是会说反话的 bug）；
 *   3) 方向页的决策区认出同一条决定（曾决定做 / 曾判定不做）。
 * 三个页面读的是 projects 表同一行字段，这里逐页看界面，不看库。
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_VDC ?? 4359)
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
  console.error(`preview 没起来（端口 ${PORT}）`)
  process.exit(1)
}

let pass = 0
let fail = 0
const ok = (name, cond, got) => {
  if (cond) {
    pass++
    console.log(`PASS  ${name}`)
  } else {
    fail++
    console.log(`FAIL  ${name}: ${typeof got === 'string' ? got : JSON.stringify(got)}`)
  }
}

/** 种一个「选题+方向都填满」的项目，verdict 由参数决定 */
async function seed(page, verdict, note = '') {
  await page.evaluate(
    async ({ verdict, note }) => {
      localStorage.setItem('nf:sync-token', 'e2e')
      localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
      localStorage.removeItem('nf:active-role')
      const open = () =>
        new Promise((resolve) => {
          const r = indexedDB.open('novel-forge')
          r.onsuccess = () => resolve(r.result)
          r.onerror = () => resolve(null)
        })
      const db = await open()
      if (!db) return
      const now = Date.now()
      await new Promise((resolve) => {
        const tx = db.transaction(['projects'], 'readwrite')
        tx.objectStore('projects').put({
          id: 1,
          gid: crypto.randomUUID(),
          title: '拍板联动',
          genreGroup: '幻想类',
          subGenres: ['玄幻'],
          tags: ['群像'],
          pitch: '一个只能靠卖货换线索的夜班店员',
          channel: '男频',
          platform: '番茄',
          targetWords: 1000000,
          chapterWords: 3000,
          dailyWords: 6000,
          verdict,
          verdictNote: note,
          createdAt: now,
          updatedAt: now,
        })
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => resolve(false)
      })
    },
    { verdict, note },
  )
}

const { chromium } = await import('playwright')
const browser = await chromium.launch(chromiumLaunchOptions())

async function openAt(hash, verdict, note) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await ctx.newPage()
  await page.goto(BASE)
  await seed(page, verdict, note)
  await sleep(400)
  await page.reload()
  await enterWorkbench(page)
  await page.goto(`${BASE}/#${hash}`)
  await sleep(1200)
  return { page, ctx }
}

/* ① 三档决定，项目库都说得出人话 */
for (const [value, want] of [
  ['doing', '历史决定：决定做'],
  ['pivot', '历史决定：换角度'],
  ['not', '历史决定：不做'],
]) {
  const { page, ctx } = await openAt('/projects', value, value === 'not' ? '同题材已有三本头部' : '')
  const titled = await page.locator(`[title*="${want}"]`).count()
  ok(`项目库：verdict=${value} 显示「${want}」`, titled >= 1, titled)
  await ctx.close()
}

/* ② 旧口径值：不许冒充「不做」 */
for (const legacy of ['go', 'drop']) {
  const { page, ctx } = await openAt('/projects', legacy)
  const html = await page.locator('body').innerText()
  const bad = await page.locator('[title*="历史决定：不做"]').count()
  ok(`项目库：旧值 ${legacy} 不显示成「不做」`, bad === 0, bad)
  ok(`项目库：旧值 ${legacy} 有「旧记录」标记`, (await page.locator('[title*="历史决定：旧记录"]').count()) >= 1, html.slice(0, 60))
  await ctx.close()
}

/* ③ 方向页：同一条决定在两页都认得 */
for (const [value, want] of [
  ['doing', '曾决定做'],
  ['pivot', '曾换角度'],
  ['not', '曾判定不做'],
]) {
  const { page, ctx } = await openAt('/direction', value, value === 'not' ? '不做的理由' : '')
  const text = await page.locator('#main').innerText()
  ok(`方向页：verdict=${value} 显示「${want}」`, text.includes(want), text.replace(/\s+/g, ' ').slice(0, 60))
  await ctx.close()
}

/* ④ 方向页认不出的旧值：写「旧记录」，不写「曾判定不做」 */
{
  const { page, ctx } = await openAt('/direction', 'go')
  const text = await page.locator('#main').innerText()
  ok('方向页：旧值 go 不显示「曾判定不做」', !text.includes('曾判定不做'), '')
  ok('方向页：旧值 go 显示「旧记录」', text.includes('旧记录'), text.replace(/\s+/g, ' ').slice(0, 60))
  await ctx.close()
}

await browser.close()
server.kill()
console.log(`\n${pass}/${pass + fail} 通过`)
process.exit(fail ? 1 : 0)
