/**
 * AI 辅助 + 市场调研界面审查（2026-12-18）修复的真机冒烟。
 *
 * 覆盖本次审查 P0/P1 的可交互部分：
 *   1) 市场调研只读身份：只读横幅出现、删除按钮消失、刷新名次禁用（P0-V1）
 *   2) 手动录入退路存在且可用：粘贴书单 → 解析 → 录入 → benchmarks 落库（P0-V2）
 *   3) 切回作者身份不刷新即可恢复写权限（P0-V1 的实时同步）
 *   4) AI 说明页四处功能清单（P1-A6，含大纲页）
 *
 * 跑法：先 npm run build，再 node e2e/verify-ai-market-audit.mjs
 * 独立端口，避免和别的 e2e 脚本抢 preview。
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync } from 'node:fs'
import { enterWorkbench } from './enter.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_AIM_PORT ?? 4212)
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
process.on('exit', () => { if (!server.killed) server.kill() })
let up = false
for (let i = 0; i < 60; i++) {
  try { if ((await fetch(BASE)).ok) { up = true; break } } catch { /* 还没起来 */ }
  await sleep(250)
}
if (!up) { console.error('preview 没起来'); process.exit(1) }

let chromium
try { ;({ chromium } = await import('playwright')) } catch { console.error('缺 playwright'); process.exit(1) }
const pdir = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
const exe = process.env.NF_CHROMIUM || (existsSync(pdir)
  ? readdirSync(pdir).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => b.split('-')[1] - a.split('-')[1])
      .map((d) => path.join(pdir, d, 'chrome-win64', 'chrome.exe')).find(existsSync)
  : null)
const browser = await chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) })
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } })

const R = []
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : `  (应为 ${JSON.stringify(expected)})`}`)
  R.push(ok)
  return ok
}
const info = (name, value) => console.log(`INFO  ${name}: ${JSON.stringify(value)}`)

/** 注入一个空项目 + 一条对标书，保留库结构 */
const seed = (page) => page.evaluate(() => new Promise((res) => {
  localStorage.setItem('nf:sync-token', 'e2e')
  localStorage.setItem('nf:sync-user', 'e2e')
  localStorage.setItem('nf:active-role', '作者')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const db = r.result
    const now = Date.now()
    const names = Array.from(db.objectStoreNames)
    const need = ['projects', 'benchmarks']
    const clear = need.filter((t) => names.includes(t))
    const tx = db.transaction(clear, 'readwrite')
    for (const t of clear) tx.objectStore(t).clear()
    tx.objectStore('projects').put({
      id: 1, gid: crypto.randomUUID(), title: '市场调研冒烟', genreGroup: '玄幻', subGenres: [],
      tags: [], pitch: '', channel: '男频免费', chapterWords: 2500, createdAt: now, updatedAt: now,
    })
    tx.objectStore('benchmarks').put({
      id: 1, gid: crypto.randomUUID(), projectId: 1, title: '已有对标', author: '某作者',
      words: 100, status: '连载', favorites: 0, firstOrder: 0, dailyWords: 0, chapterWords: 0,
      rating: 0, tags: [], blurb: '', opening: '', pitchClash: false,
      rank: 3, movement: '', createdAt: now, updatedAt: now,
    })
    tx.oncomplete = () => res({ ok: true })
    tx.onerror = () => res({ ok: false, error: String(tx.error) })
  }
  r.onerror = () => res({ ok: false, error: String(r.error) })
}))

const setRole = (page, role) => page.evaluate((r) => {
  localStorage.setItem('nf:active-role', r)
  window.dispatchEvent(new Event('focus'))
}, role)

const readBenchmarks = (page) => page.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const q = r.result.transaction('benchmarks', 'readonly').objectStore('benchmarks').getAll()
    q.onsuccess = () => res((q.result || []).map((b) => b.title))
    q.onerror = () => res([])
  }
}))

const readMaxFirstOrder = (page) => page.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const q = r.result.transaction('benchmarks', 'readonly').objectStore('benchmarks').getAll()
    q.onsuccess = () => res((q.result || []).map((b) => b.firstOrder || 0).sort((a, b) => b - a)[0] ?? 0)
    q.onerror = () => res(-1)
  }
}))

const gotoVerify = async (page) => {
  await page.goto(`${BASE}/#/verify`)
  await page.waitForSelector('text=已导入对标', { timeout: 15000 })
}

console.log('STEP  goto BASE + seed')
await page.goto(BASE)
await seed(page)
await sleep(400)
await page.reload()
await enterWorkbench(page)
await gotoVerify(page)

/* ---- 1. 作者身份：写权限在 ---- */
console.log('STEP  作者身份：删除按钮 / 手动录入存在')
check('作者可见删除按钮', await page.getByRole('button', { name: '删除' }).count() >= 1, true)
check('粘贴书单区块存在', await page.getByRole('button', { name: '粘贴书单' }).count() >= 1, true)

/* ---- 1b. 0.9.3 结论条 / 三灯 / 采样表单 ---- */
console.log('STEP  结论条与三灯')
check('结论条显示对标本数', await page.getByText(/对标 1 本/).count() >= 1, true)
check('首订未采到时写「未采到」', await page.getByText(/未采到（行内「补录」）/).count() >= 1, true)
check('三灯三项齐', [
  await page.getByText('标签重合').count(),
  await page.getByText('卖点撞车').count(),
  await page.getByText('开篇撞车').count(),
].every((n) => n >= 1), true)
check('还没采样时信号判「数据不足」', await page.getByText('数据不足').count() >= 1, true)
check('采样表单三项在', [
  await page.getByLabel('同题材前 50 本数').count(),
  await page.getByLabel('头部平均字数（万）').count(),
  await page.getByLabel('近 90 天新书数').count(),
].every((n) => n === 1), true)

/* ---- 2. 只读身份：横幅 + 门控 ---- */
console.log('STEP  切只读身份（不刷新）')
await setRole(page, '只读')
await sleep(400)
check('只读横幅出现', await page.getByText(/只读模式/).count() >= 1, true)
check('只读无删除按钮', await page.getByRole('button', { name: '删除' }).count(), 0)
check('只读无补录按钮', await page.getByRole('button', { name: '补录', exact: true }).count(), 0)
const refreshDisabled = await page.getByRole('button', { name: /刷新名次/ }).isDisabled().catch(() => null)
check('只读刷新名次禁用', refreshDisabled, true)
check('手动录入提示只读', await page.getByText(/当前身份只读，不能修改调研数据/).count() >= 1, true)

/* ---- 3. 切回作者：实时恢复 ---- */
console.log('STEP  切回作者（不刷新）')
await setRole(page, '作者')
await sleep(400)
check('作者删除按钮恢复', await page.getByRole('button', { name: '删除' }).count() >= 1, true)
check('只读横幅消失', await page.getByText(/只读模式/).count(), 0)

/* ---- 4. 手动录入退路 ---- */
console.log('STEP  手动录入：粘贴书单 → 解析 → 录入')
const before = await readBenchmarks(page)
info('录入前对标书', before)
const ta = page.locator('textarea').first()
await ta.fill('冒烟书A | 作者甲 | 300 | 连载\n冒烟书B|作者乙|200|完结')
await page.getByRole('button', { name: '解析', exact: true }).click()
await sleep(300)
check('解析出 2 本', await page.getByText(/解析 2 本 · 可导入 2 本/).count() >= 1, true)
await page.getByRole('button', { name: /录入 2 本/ }).click()
await sleep(600)
const after = await readBenchmarks(page)
info('录入后对标书', after)
check('录入后 benchmarks 含新书', after.includes('冒烟书A') && after.includes('冒烟书B'), true)

/* ---- 4b. 行内补录：首订落库并进表格 ---- */
console.log('STEP  行内补录：首订进表格与库')
await page.getByRole('button', { name: '补录', exact: true }).first().click()
await sleep(400)
check('补录抽屉打开', await page.locator('[role="dialog"]').count() >= 1, true)
await page.getByLabel('首订（人工估算）').fill('5000')
await page.getByRole('button', { name: '保存', exact: true }).click()
await sleep(600)
check('首订写进 benchmarks', await readMaxFirstOrder(page), 5000)
check('表格出现人工首订', await page.getByText('首订 5000').count() >= 1, true)

/* ---- 5. AI 说明页四处清单 ---- */
console.log('STEP  AI 说明页：四处功能清单')
await page.goto(`${BASE}/#/ai`)
await page.waitForSelector('text=现在能在哪用', { timeout: 15000 })
// 0.9.1：AI 说明页已从「四处」改成「三处」，这条断言一直没跟着改（本脚本不在 test:gate 里，漂了很久）
check('说明页写三处', await page.getByText(/三个入口。共同点/).count() >= 1, true)
check('说明页含大纲页', await page.getByText(/大纲/, { exact: false }).count() >= 1, true)

/* ---- 6. AI 测试连接：未签知情书不发送任何外发请求（P0-A1） ---- */
console.log('STEP  AI 测试连接闸门：未签知情书不发请求')
// 清掉外发知情标记，确保回到「未签」状态
await page.evaluate(() => localStorage.removeItem('nf:ai-egress-ack'))
await page.goto(`${BASE}/#/settings?tab=ai`)
await page.waitForSelector('text=接口配置', { timeout: 15000 })
// 记录所有 chat/completions 请求（测试连接若误发会被抓到）
let egressCount = 0
const onReq = (req) => { if (/\/chat\/completions/.test(req.url())) egressCount++ }
page.on('request', onReq)
// 填一个本地假地址 + 假 Key，点「测试连接」——正确行为是先弹知情书，不发请求
// Base URL / 模型 / Key 三个输入框
const urlInput = page.locator('input[placeholder="https://api.openai.com/v1"]')
const modelInput = page.locator('input[placeholder="gpt-4o-mini"]')
const keyInput = page.locator('input[placeholder="sk-..."]')
await urlInput.fill('http://127.0.0.1:59999/v1')
await modelInput.fill('test-model')
await keyInput.fill('sk-e2e-secret')
await page.getByRole('button', { name: '测试连接' }).click()
await sleep(600)
check('未签知情书弹出外发说明', await page.getByText(/开启前先看清楚：哪些内容会离开这台电脑/).count() >= 1, true)
check('未签知情书未发任何请求', egressCount, 0)
// 知情书里明说测试连接也发 Key
check('知情书说明测试连接也发Key', await page.getByText(/连「测试连接」也会把你在上面填的 API Key/).count() >= 1, true)
// 点「继续测试」：此时会真发请求（到不可达地址），但闸门已放行
await page.getByRole('button', { name: /继续测试连接/ }).click()
await sleep(800)
check('知情后放行测试请求', egressCount >= 1, true)
page.off('request', onReq)

console.log(`\nRESULT  ${R.filter(Boolean).length}/${R.length} PASS`)
await browser.close()
server.kill()
process.exit(R.every(Boolean) ? 0 : 1)
