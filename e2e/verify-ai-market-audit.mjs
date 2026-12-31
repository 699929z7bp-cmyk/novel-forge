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
const pageErrs = []
page.on('pageerror', (e) => pageErrs.push(String(e).slice(0, 300)))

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
    const need = ['projects', 'benchmarks', 'benchmarkSnapshots']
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
      source: 'qidian', board: 'yuepiao', sourceBookId: 'smoke-b1',
    })
    // 0.9.4 P-5：一条 8 天前、一条今天 —— 「近 7 天」才有得比
    if (names.includes('benchmarkSnapshots')) {
      const st = tx.objectStore('benchmarkSnapshots')
      st.clear()
      const day = (back) => {
        const t = new Date()
        t.setDate(t.getDate() - back)
        return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
      }
      st.put({ projectId: 1, date: day(8), sourceBookId: 'smoke-b1', source: 'qidian', board: 'yuepiao', position: 12, createdAt: now })
      st.put({ projectId: 1, date: day(0), sourceBookId: 'smoke-b1', source: 'qidian', board: 'yuepiao', position: 3, createdAt: now })
    }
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

/* ---- 1c. 0.9.4 P-5：名次快照 → 近 7 天汇总 ---- */
console.log('STEP  近 7 天名次汇总（快照表）')
check('台账顶部有一句「近 7 天」', await page.getByText(/近 7 天/).count() >= 1, true)
const digestText = await page.getByText(/近 7 天/).first().innerText().catch(() => '')
info('近 7 天汇总', digestText.replace(/\s+/g, ' '))
check('8 天前 12 名 → 今天 3 名，算成升 1 本', /↑1/.test(digestText), true)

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

/* ---- 4c. 0.9.4 P-1：导出 CSV / 复制表格 ---- */
console.log('STEP  0.9.4：导出 CSV 与复制表格')
check('动作行有「导出 CSV」', await page.getByRole('button', { name: '导出 CSV' }).count(), 1)
check('动作行有「复制表格」', await page.getByRole('button', { name: '复制表格' }).count(), 1)
const [download] = await Promise.all([
  page.waitForEvent('download', { timeout: 8000 }).catch(() => null),
  page.getByRole('button', { name: '导出 CSV' }).click(),
])
const dlName = download ? download.suggestedFilename() : ''
info('导出文件名', dlName)
check('点导出真的落一个 CSV 文件', /对标台账.*\.csv$/.test(dlName), true)

/* ---- 4d. 0.9.4 P-2：对比带 id → 方向页一键填「像什么」 ---- */
console.log('STEP  0.9.4：对比带 id，一键填「像什么」')
await page.getByRole('button', { name: '对比', exact: true }).first().click()
await page.waitForURL(/compareId=\d+/, { timeout: 10000 }).catch(() => {})
check('跳转 URL 带 compareId', /compareId=\d+/.test(page.url()), true)
await page.waitForSelector('text=对标对照', { timeout: 15000 })
check('方向页 banner 摆出字数实数', await page.getByText(/万字/).count() >= 1, true)
await page.getByRole('button', { name: '填进「像什么」' }).click()
await sleep(700)
const likeVals = await page.locator('textarea').evaluateAll((els) => els.map((e) => e.value))
check('书名写进「像什么」', likeVals.some((v) => v.includes('《已有对标》')), true)

/* ---- 4e. 0.9.4 P-3：数据页的 DaoSearch 说明 + 清除 Key ---- */
console.log('STEP  0.9.4：设置 · 数据与备份里的 DaoSearch')
await page.evaluate(() => localStorage.setItem('nf:ds-key', 'ds-e2e-123456'))
await page.goto(`${BASE}/#/settings?tab=data`)
await page.waitForSelector('text=第三方数据：DaoSearch 榜单', { timeout: 15000 })
check('写明 Key 只存这台机器', await page.getByText(/只存这台机器的浏览器本地/).count() >= 1, true)
check('写明商用要自行取得授权', await page.getByText(/需要自行向 DaoSearch 取得授权/).count() >= 1, true)
check('数据页有「清除 Key」', await page.getByRole('button', { name: '清除 Key' }).count(), 1)
await page.getByRole('button', { name: '清除 Key' }).click()
await page.getByRole('button', { name: '确认清除' }).click()
await sleep(600)
check('清除后本机没有 nf:ds-key', await page.evaluate(() => localStorage.getItem('nf:ds-key')), null)

/* ---- 4f. 0.9.4 P-4：对标中位进选题页与总览 ---- */
console.log('STEP  0.9.4：对标中位进选题页 / 总览')
await page.goto(`${BASE}/#/setup`)
await page.waitForSelector('[data-testid="topic-bench-line"]', { timeout: 15000 })
const benchLine = (await page.locator('[data-testid="topic-bench-line"]').innerText()).replace(/\s+/g, ' ')
info('选题页对标行', benchLine)
check('选题页写「对标 N 本」', /对标 \d+ 本/.test(benchLine), true)
check('选题页写字数中位', /字数中位 \d+ 万/.test(benchLine), true)
await page.goto(`${BASE}/#/overview`)
await page.getByText('创作工作台').first().waitFor({ timeout: 20000 })
await sleep(300)
// 「创作总览」在「结构」折叠区里：先展开再断言，否则断的只是折叠状态
const fold = page.getByRole('button', { name: /结构/ }).first()
if ((await fold.getAttribute('aria-expanded')) === 'false') {
  await fold.click()
  await sleep(500)
}
check('总览写「对标中位」', await page.getByText(/对标中位 \d+ 万/).count() >= 1, true)
check('总览页没有运行时异常', pageErrs.length, 0)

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
